import {existsSync,readFileSync} from 'node:fs'

export function isContainerEnvironment({
  env=process.env,
  exists=existsSync,
  readText=readFileSync
}={}){
  if(env.HUMANOIT_IN_CONTAINER==='1')return true
  if(env.HUMANOIT_IN_CONTAINER==='0')return false
  if(env.RAILWAY_SERVICE_ID||env.KUBERNETES_SERVICE_HOST||env.HUMANOIT_CONTAINER==='1')return true
  if(exists('/.dockerenv')||exists('/run/.containerenv'))return true
  try{
    const cgroup=readText('/proc/1/cgroup','utf8')
    return /(?:docker|containerd|kubepods|lxc|podman)/i.test(cgroup)
  }catch{
    return false
  }
}

export function containerBindHost(container=isContainerEnvironment()){
  return container?'0.0.0.0':'127.0.0.1'
}
