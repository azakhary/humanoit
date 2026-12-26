// Offline use of the package converter for fitting a face to photos.
//   node scripts/gnm/landmarks.mjs model.tflite metadata.json gnm_openxr_head.npz identity_decoder_model.npz gnm.bin output/gnm-face.bin
import {readFile,writeFile} from 'node:fs/promises'
import {convertLandmarks} from '../../services/gnm-landmarks.mjs'

const [output,...inputs]=process.argv.slice(2).reverse()
if(inputs.length!==5){
  console.error('Usage: node scripts/gnm/landmarks.mjs model.tflite metadata.json gnm_openxr_head.npz identity_decoder_model.npz gnm.bin gnm-face.bin')
  process.exit(2)
}
await writeFile(output,convertLandmarks(...await Promise.all(inputs.reverse().map(path=>readFile(path)))))
