// Offline use of the package converter.
//   node scripts/gnm/convert.mjs gnm_body.npz gnm_openxr_head.npz output/gnm.bin
import {readFile,writeFile} from 'node:fs/promises'
import {convertGnm} from '../../services/gnm-convert.mjs'

const [body,head,output]=process.argv.slice(2)
if(!output){
  console.error('Usage: node scripts/gnm/convert.mjs gnm_body.npz gnm_openxr_head.npz gnm.bin')
  process.exit(2)
}
await writeFile(output,await convertGnm(await readFile(body),await readFile(head)))
