// Google's published GNM body model, the named expressions of its head, the model that
// finds that head in a photo and the one that draws people, all Apache 2.0.
// Each address names a commit, because the files of a branch can change.
const release='https://huggingface.co/google/gnm-v4/resolve/8d61589a34a9d2edbaf29a36bf280421f3aab632/v4_0/'
const landmarks='https://huggingface.co/google/glr-v4'
const detector=landmarks+'/resolve/e7139c988ea7c1c6f0fc481fc0a5d7198f0f217a/v4_0/tflite/glr_head_small/'
const code='google/GNM/69a73d4e70c0daacdb2af9e71cc8e52260868781/gnm/shape/data/semantic_sampler/'
export const gnmSource={
  page:'https://huggingface.co/google/gnm-v4',
  body:{name:'gnm_body.npz',url:release+'gnm_body.npz',bytes:78725750,
    sha256:'262c7a3ff1a3b28926b3b251324a58c465eace7a8d1950c9da28f41db3556353'},
  expressions:{name:'gnm_openxr_head.npz',url:release+'gnm_openxr_head.npz',bytes:33613623,
    sha256:'92b12b276fa9612c529ff58ff68847691ba31ec3551f498f8f7e32a5dc544229'},
  people:{name:'identity_decoder_model.npz',url:'https://raw.githubusercontent.com/'+code+'identity_decoder_model.npz',bytes:1232418,
    sha256:'8fea40438bcf168a4e921964900576f45b480fad5bb7bd73601aab6f7b2ea309'},
  landmarks:{page:landmarks,
    model:{name:'model.tflite',url:detector+'model.tflite',bytes:33359088,
      sha256:'3bc19356b095dd4973e9781c771eb0838787f7dc5c3e1544b56c7670d01cb174'},
    metadata:{name:'metadata.json',url:detector+'metadata.json',bytes:74506,
      sha256:'6e3426d4e9d84eeef0fc6fd29b00ed01ce7ea57d7da85e729a00c16bf41102b2'}}
}
