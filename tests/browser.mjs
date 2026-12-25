import {existsSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

export const binary=[process.env.HUMANOIT_BROWSER,'/usr/lib/chromium/chromium','/usr/bin/google-chrome-stable','/usr/bin/google-chrome',
  '/usr/bin/chromium-browser','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(path=>path&&existsSync(path))

// Bundle a module and call run(page) on a blank page where it is window.app.
export async function withPage(contents,run){
  const {outputFiles}=await build({stdin:{contents,resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,
    format:'iife',globalName:'app',outdir:'out',jsx:'automatic',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},
    loader:{'.woff2':'dataurl','.woff':'dataurl'}})
  const text=type=>outputFiles.find(f=>f.path.endsWith(type))?.text||''
  const browser=await chromium.launch({executablePath:binary})
  try{
    const page=await browser.newPage(),errors=[]
    page.setDefaultTimeout(5000)
    page.on('pageerror',error=>errors.push(error.message))
    await page.setContent('<!doctype html><body></body>')
    await page.addStyleTag({content:text('.css')})
    await page.addScriptTag({content:text('.js')})
    await run(page)
    if(errors.length)throw Error(errors.join('\n'))
  }finally{await browser.close()}
}
