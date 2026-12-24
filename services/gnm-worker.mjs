// Runs one conversion beside the server. See convertAside in gnm-install.mjs.
import {readFile} from 'node:fs/promises'
import {parentPort,workerData} from 'node:worker_threads'

const {module,name,files,body}=workerData
const [convert,sources]=[(await import(module))[name],await Promise.all(files.map(file=>readFile(file)))]
parentPort.postMessage(await convert(...sources,...(body?[body]:[])))
