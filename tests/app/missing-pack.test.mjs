import {test} from 'node:test'
import assert from 'node:assert/strict'
import {strToU8} from 'fflate'
import {added,askForPack,MissingPack,openWithoutPack} from '../../src/app/bodies.js'
import {engineFor,stateFor} from '../../src/app/runtime.js'
import {readProject} from '../../src/app/storage.js'

// The page keeps the empty MetaHuman tables it opened with. A pack that was installed meanwhile gave a
// MetaHuman without pose correctives, and a project file ended in "Project unavailable".
test('a page that opened without the MetaHuman pack opens no MetaHuman until it is loaded again',async t=>{
  const {location,history}=globalThis,file=id=>strToU8(JSON.stringify(stateFor(undefined,id)))
  added.guest={file:'guest.bin'}
  t.after(()=>{delete added.guest;Object.assign(globalThis,{location,history})})
  globalThis.history={state:{workspace:{file:'Ada.humanoit'}},replaceState(next){this.state=next}}
  globalThis.location={href:'http://localhost/editor',reload(){}}
  assert.equal((await readProject(file('epic'),null)).engine,'epic')
  assert.equal(openWithoutPack(null,['guest.bin']),true)
  await assert.rejects(engineFor('epic'),MissingPack)
  await assert.rejects(readProject(file('epic'),null),MissingPack)
  const {engine:_,...older}=stateFor(undefined,'epic')
  await assert.rejects(readProject(strToU8(JSON.stringify(older)),null),MissingPack)
  assert.equal((await readProject(file('momentum'),null)).engine,'momentum')
  // Any other file must not be announced as a MetaHuman project.
  await assert.rejects(readProject(strToU8('{"a":1}'),null),/Choose a Humanoit project/)
  // The setup page names the file, because the browser forgets a file from outside the workspace.
  askForPack('Ada.humanoit')
  assert.deepEqual(globalThis.history.state,{workspace:{file:'Ada.humanoit'},needsPack:'Ada.humanoit'})
})
