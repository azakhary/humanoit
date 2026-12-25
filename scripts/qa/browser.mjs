// Shared browser setup for the QA scripts. Set HUMANOIT_BROWSER to a Chromium
// binary, and HUMANOIT_BROWSER_ARGS to its flags, when Chrome is not installed.
import {chromium} from 'playwright-core'
const {HUMANOIT_BROWSER:binary,HUMANOIT_BROWSER_ARGS:flags=''}=process.env
const launch=chromium.launch.bind(chromium)
let ready=false

// A dropdown is a ui-select. Its value lives in the native select beside it.
async function patch(browser){
  if(ready)return
  ready=true
  const context=await browser.newContext(),page=await context.newPage()
  const proto=Object.getPrototypeOf(page.locator('select'))
  await context.close()
  const original=proto.selectOption
  proto.selectOption=async function(choice,options){
    await this.first().waitFor({state:'attached',timeout:options?.timeout})
    const own=this.and(this.page().locator('select'))
    if(await own.count())return original.call(own,choice,options)
    const native=this.locator('xpath=ancestor::ui-select[1]/preceding-sibling::select[1]')
    if(await native.count())return original.call(native,choice,options)
    await this.click(options)
    const list=this.page().locator('[data-slot=select-content][data-open]')
    const value=typeof choice==='object'?choice.value:choice
    await (value==null?list.getByRole('option',{name:choice.label,exact:true}):
      list.locator('[data-slot=select-item][data-value='+JSON.stringify(String(value))+']')).click(options)
  }
}
chromium.launch=async(options={})=>{
  const {channel,...rest}=options
  const browser=await launch(binary?{...rest,executablePath:binary,args:[...rest.args||[],...flags.split(/ (?=--)/).filter(Boolean)]}:options)
  await patch(browser)
  return browser
}
export {chromium}
