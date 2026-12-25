// Connect an assistant to the editor that npm start serves: approve Companion,
// copy the instructions, run the exact server they name, edit and reconnect.
// Set HUMANOIT_QA_FILES=1 to also save and export. Use a throwaway
// HUMANOIT_DATABASE for that, because the files stay in the database.
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {chromium} from './browser.mjs'

const origin=new URL(process.env.HUMANOIT_URL||'http://localhost:3000').origin
const home=await mkdtemp(join(tmpdir(),'humanoit-mcp-start-'))
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1280,height:840}})
page.setDefaultTimeout(8000)
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}}))
const click=name=>page.getByRole('button',{name,exact:true}).click()
const ready=()=>page.locator('html[data-ready="true"]').waitFor({state:'attached',timeout:60000})
const files=process.env.HUMANOIT_QA_FILES==='1'
let client
async function assistant({command,args}){
  client=new Client({name:'humanoit-qa',version:'1.0.0'})
  await client.connect(new StdioClientTransport({command,args,
    env:{PATH:process.env.PATH,HOME:home,USERPROFILE:home,LOCALAPPDATA:home,XDG_CONFIG_HOME:home}}))
}
async function run(name,args={}){
  const result=await client.callTool({name,arguments:args})
  assert.ok(!result.isError,name+': '+result.content[0].text)
  return result.structuredContent
}
try{
  await page.goto(origin+'/editor')
  await ready()
  await click('Settings')
  await click('AI assistant (MCP)')
  await page.getByText('Allow editor control',{exact:true}).click()
  await page.getByText('Allow viewport captures',{exact:true}).click()
  if(files)await page.getByText('Allow project files',{exact:true}).click()
  await click('Enable MCP')
  await page.getByText('Remember this connection',{exact:true}).filter({visible:true}).click()
  const [approval]=await Promise.all([page.waitForEvent('popup'),click('Connect')])
  await approval.getByRole('button',{name:'Allow connection'}).click()
  await click('Copy instructions')
  await page.waitForFunction(()=>window.copied?.includes('with code '))
  const line=await page.evaluate(()=>window.copied)
  const server=JSON.parse(line.match(/exact configuration (\{.*?\})/)[1])
  assert.equal(server.args[1],origin)
  const [,code,port]=line.match(/with code ([a-f0-9-]+) and port (\d+)/)
  await assistant(server)
  assert.ok((await run('humanoit_pair',{code,port:Number(port)})).connected)
  await page.locator('.settings-footer').getByRole('button',{name:'Cancel'}).click()
  const {tools}=await client.listTools(),{resources}=await client.listResources()
  for(const {uri} of resources)assert.ok((await client.readResource({uri})).contents[0].text.length>200,uri)
  const before=await run('humanoit_inspect')
  assert.equal(before.access,'control')
  for(const panel of ['Hair','Clothing','Body'])assert.equal((await run('humanoit_open_panel',{panel})).panel,panel)
  const controls=await run('humanoit_list_controls',{query:'body.'})
  assert.ok(JSON.stringify(controls).includes('body.'))
  const garment=before.garments[0]?.id,color='#5577aa'
  if(garment){
    assert.equal((await run('humanoit_set_garment_color',{garment,color})).garments[0].color,color)
    await page.locator('button[aria-label^="Undo ("]').first().click()
    await page.locator('.busy:not([hidden])').waitFor({state:'detached'})
    assert.deepEqual((await run('humanoit_inspect')).garments,before.garments)
  }
  const shot=await client.callTool({name:'humanoit_capture',arguments:{angle:'front',focus:'full',width:512,height:512}})
  assert.ok(!shot.isError,shot.content[0].text)
  assert.ok(shot.content.some(part=>part.type==='image'&&part.data.length>1000))
  if(files){
    const name='qa-'+Date.now(),file=name+'.humanoit',list=async()=>(await run('humanoit_list_projects')).files
    assert.equal((await run('humanoit_inspect')).projects.writable,true)
    assert.equal((await run('humanoit_save_project',{name})).file,file)
    assert.ok((await list()).includes(file))
    if(garment)await run('humanoit_set_garment_color',{garment,color})
    assert.equal((await run('humanoit_save_project',{expectedFile:file})).file,file)
    assert.equal((await run('humanoit_save_project',{expectedFile:file,mode:'flush'})).status,'saved')
    await run('humanoit_save_project',{expectedFile:file,mode:'checkpoint',name:name+'-copy'})
    const taken=await client.callTool({name:'humanoit_save_project',arguments:{name:name+'-copy'}})
    assert.match(taken.content[0].text,/taken/)
    const stale=await client.callTool({name:'humanoit_save_project',arguments:{expectedFile:'other.humanoit'}})
    assert.match(stale.content[0].text,/active project changed/)
    assert.equal((await run('humanoit_open_project',{name:name+'-copy.humanoit'})).file,name+'-copy.humanoit')
    if(garment)assert.equal((await run('humanoit_inspect')).garments[0].color,color)
    await run('humanoit_list_hairstyles')
    // A fresh browser has accepted no publisher terms, and only a person may.
    const exported=await client.callTool({name:'humanoit_export',arguments:{preset:'rigged',name,textures:'none'}})
    assert.match(exported.content[0].text,/Accept the .* in the editor, then retry/)
  }
  await client.close()
  await page.getByRole('button',{name:'AI assistant settings'}).and(page.locator('[data-connected=false]')).waitFor()
  await assistant(server)
  assert.equal((await run('humanoit_inspect')).access,'control')
  assert.deepEqual(errors,[])
  console.log('Connected at '+origin+'. '+tools.length+' tools and '+resources.length+' guides, panels, controls, '+
    (garment?'a garment edit, Undo, ':'')+(files?'project files, the export terms notice, ':'')+'a capture and reconnection passed.')
}finally{
  await client?.close()
  await browser.close()
  await rm(home,{recursive:true,force:true})
}
