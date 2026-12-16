"""Match the release PNGs when Linux Pillow links to the host's libz."""
import ctypes as c
from io import BytesIO
import zlib

from PIL import PngImagePlugin
from zlib_ng import zlib_ng


# Use the native stream from the pinned wheel, not a system library. The
# Python compressobj API cannot set the output buffer boundaries, which
# change the compressed bytes even with the same rows and compression level.
class Stream(c.Structure):
    _fields_ = [
        ("next_in", c.c_char_p), ("avail_in", c.c_uint32), ("total_in", c.c_size_t),
        ("next_out", c.c_void_p), ("avail_out", c.c_uint32), ("total_out", c.c_size_t),
        ("msg", c.c_void_p), ("state", c.c_void_p), ("zalloc", c.c_void_p),
        ("zfree", c.c_void_p), ("opaque", c.c_void_p), ("data_type", c.c_int),
        ("adler", c.c_uint32), ("reserved", c.c_ulong),
    ]


if zlib_ng.ZLIBNG_RUNTIME_VERSION != "2.3.3":
    raise ImportError("Linux surface conversion requires zlib-ng 2.3.3")
ng = c.CDLL(zlib_ng.__file__)
ng.zng_deflateInit2_.argtypes = [c.POINTER(Stream), *([c.c_int] * 5), c.c_char_p, c.c_int]
ng.zng_deflate.argtypes = [c.POINTER(Stream), c.c_int]
ng.zng_deflateEnd.argtypes = [c.POINTER(Stream)]


def encode_png(image, compress_level=6):
    # Let Pillow choose the PNG filters. Only process the converter's own
    # 8-bit, non-interlaced images, never a PNG supplied by the editor.
    chunks = PngImagePlugin.getchunks(image, compress_level=0)
    rows = zlib.decompress(b"".join(data for tag, data, _ in chunks if tag == b"IDAT"))
    stride = 1 + image.width * len(image.getbands())
    if image.mode not in ("L", "RGB", "RGBA") or len(rows) != stride * image.height:
        raise ValueError("Unexpected surface layout")
    result = BytesIO()
    result.write(b"\x89PNG\r\n\x1a\n")
    PngImagePlugin.putchunk(result, b"IHDR", chunks[0][1])

    stream = Stream()
    output = c.create_string_buffer(65536)
    version = zlib_ng.ZLIBNG_RUNTIME_VERSION.encode()
    if ng.zng_deflateInit2_(stream, compress_level, zlib.DEFLATED, 15, 9, zlib.Z_FILTERED,
                            version, c.sizeof(stream)) != 0:
        raise ValueError("Cannot initialize surface compression")
    try:
        # Pillow feeds one filtered row at a time and fills 64 KiB IDATs.
        for start in range(0, len(rows) + 1, stride):
            finish = start == len(rows)
            stream.next_in = rows[start:start + stride]
            stream.avail_in = 0 if finish else stride
            while True:
                if not stream.avail_out:
                    stream.next_out = c.addressof(output)
                    stream.avail_out = len(output)
                status = ng.zng_deflate(stream, zlib.Z_FINISH if finish else zlib.Z_NO_FLUSH)
                if status not in (0, 1):
                    raise ValueError("Surface compression failed")
                if not stream.avail_out or status == 1:
                    PngImagePlugin.putchunk(result, b"IDAT", output.raw[:len(output) - stream.avail_out])
                if status == 1 or (not finish and not stream.avail_in):
                    break
    finally:
        ng.zng_deflateEnd(stream)
    PngImagePlugin.putchunk(result, b"IEND")
    return result.getvalue()
