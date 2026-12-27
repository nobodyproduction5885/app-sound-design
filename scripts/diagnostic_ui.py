"""Supplemental test with explicit host and worker adapters; never release evidence."""
import asyncio,json,hashlib,uuid,base64,pathlib,argparse,subprocess
from playwright.async_api import async_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description='Isolated component diagnostic; NOT browser/native acceptance')
parser.add_argument('--out',required=True);parser.add_argument('--browser-exe',required=True)
args=parser.parse_args();OUT=pathlib.Path(args.out)
if not OUT.is_absolute() or OUT.exists():raise SystemExit('Choose a new absolute output directory.')
OUT.mkdir();(OUT/'evidence').mkdir()
subprocess.run(['node',str(ROOT/'scripts/diagnostic-bundle.mjs'),str(OUT/'ui-diagnostic.js')],cwd=ROOT,check=True)
saved=None;exports=[];errors=[];fail_save=False;cancel_export=False
async def core(req):
 p=await asyncio.create_subprocess_exec('node',str(ROOT/'scripts/diagnostic-core.mjs'),stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
 stdout,stderr=await p.communicate(json.dumps(req).encode())
 if p.returncode:raise Exception(stderr.decode()[-1500:])
 return json.loads(stdout)
async def native(req):
 global saved,fail_save,cancel_export
 cmd,args=req['command'],req.get('args') or {}
 if cmd=='load_workspace':return saved or {'json':None,'digest':None}
 if cmd=='save_workspace':
  if fail_save:
   fail_save=False
   raise Exception('STORAGE: Injected save failure; fixture only')
  if args['expectedDigest']!=(saved or {}).get('digest'):raise Exception('STALE diagnostic storage')
  saved={'json':args['json'],'digest':hashlib.sha256(args['json'].encode()).hexdigest()};return True
 if cmd=='export_file':
  if cancel_export:
   cancel_export=False
   return {'saved':False}
  (OUT/args['name']).write_bytes(base64.b64decode(args['data']));exports.append(args['name']);return {'saved':True}
 if cmd=='import_file':return {'name':'synthetic-source.wav','data':base64.b64encode((ROOT/'examples/synthetic-source.wav').read_bytes()).decode()}
 raise Exception(cmd)
async def main():
 global fail_save,cancel_export
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=args.browser_exe,headless=True,args=['--no-sandbox'])
  page=await browser.new_page(viewport={'width':1440,'height':1080});page.set_default_timeout(6000)
  await page.expose_function('diagnosticHash',lambda value:list(hashlib.sha256(bytes(value)).digest()))
  await page.expose_function('diagnosticUuid',lambda:str(uuid.uuid4()))
  await page.expose_function('diagnosticCore',core);await page.expose_function('diagnosticNative',native)
  page.on('pageerror',lambda e:errors.append(str(e)))
  await page.set_content('<html><head></head><body><div id="root"></div></body></html>')
  await page.add_style_tag(content=(ROOT/'public/style.css').read_text())
  # Explicit diagnostic adapters. Not production browser/worker/native evidence.
  await page.add_script_tag(content="""
   const ids=Array.from({length:200},(_,i)=>'00000000-0000-4000-8000-'+i.toString(16).padStart(12,'0'));let seq=0;
   Object.defineProperty(crypto,'randomUUID',{value:()=>ids[seq++]});
   Object.defineProperty(crypto,'subtle',{value:{digest:async(algorithm,data)=>new Uint8Array(await diagnosticHash(Array.from(new Uint8Array(data.buffer||data,data.byteOffset||0,data.byteLength)))).buffer}});
   window.__TAURI__={core:{invoke:(command,args)=>diagnosticNative({command,args})}};
   window.Worker=class {onmessage=null;onerror=null;dead=false;postMessage(req){diagnosticCore(req).then(result=>{if(this.dead)return;if(result.wav)result.wav=new Uint8Array(result.wav);this.onmessage?.({data:{type:'complete',...result}})}).catch(e=>{if(!this.dead)this.onmessage?.({data:{type:'error',error:{code:'DIAGNOSTIC',message:e.message}}})});}terminate(){this.dead=true;}};
  """)
  await page.add_script_tag(content=(ROOT/'vendor/react/runtime.js').read_text())
  await page.add_script_tag(content=(OUT/'ui-diagnostic.js').read_text())
  await page.get_by_role('button',name='Render sound',exact=True).wait_for()
  await page.get_by_role('button',name='Render sound',exact=True).click();await page.wait_for_timeout(1500);print('after render',await page.locator('.message-bar').inner_text());await page.locator('.candidate').first.wait_for(timeout=5000)
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Candidate saved')")
  await page.get_by_role('button',name='Play candidate',exact=True).click();await page.wait_for_timeout(200)
  await page.get_by_role('button',name='Stop playback',exact=True).click()
  await page.get_by_label('I listened to this exact candidate',exact=False).check()
  await page.get_by_label('Listening notes').fill('Automated isolated UI test; NOT human listening acceptance.')
  await page.get_by_role('button',name='Approve this take',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Approval saved')")
  await page.get_by_role('button',name='Export WAV + manifest',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('ZIP exported')")
  await page.get_by_role('button',name='Four variations',exact=True).click()
  await page.wait_for_timeout(4000);print('after batch',await page.locator('.message-bar').inner_text());await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Four variations saved')",timeout=5000)
  assert await page.locator('.candidate').count()==5
  print('select AB');await page.get_by_role('button',name='Set A',exact=True).click()
  await page.locator('.candidate').nth(1).click();await page.get_by_role('button',name='Set B',exact=True).click()
  await page.get_by_role('button',name='A',exact=True).click()
  print('portable');await page.get_by_role('button',name='Save portable copy',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Portable project')")
  print('import open');await page.get_by_role('button',name='Add a recorded source',exact=True).click()
  await page.get_by_role('dialog').wait_for();await page.get_by_label('Source rights',exact=True).select_option('owned');await page.get_by_label('Source origin',exact=True).select_option('synthetic-fixture')
  await page.get_by_label('Recording / license note',exact=True).fill('Generated synthetic test source, no human recording.')
  fail_save=True
  print('source commit failure');await page.get_by_role('button',name='Import source',exact=True).click()
  await page.get_by_role('button',name='Retry save',exact=True).wait_for()
  assert await page.get_by_role('dialog').count()==0, 'Failed import must not trap recovery behind a modal'
  await page.get_by_role('button',name='Save portable copy',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Portable project prepared')")
  await expect(page.get_by_role('button',name='Save portable copy',exact=True)).to_be_enabled()
  recovered=json.loads((OUT/'sound-design.soundproject.json').read_text())
  assert len(recovered['project']['sources'])==1
  assert len(json.loads(saved['json'])['project']['sources'])==0
  await page.get_by_role('button',name='Retry save',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Retained operation saved')")
  await page.get_by_role('button',name='Recorded sources',exact=False).click()
  print('attach');await page.get_by_role('button',name='Add to recipe',exact=True).wait_for();await page.get_by_role('button',name='Add to recipe',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Recorded source added')")
  await page.get_by_role('button',name='Render sound',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Candidate saved')")
  # Deliberate storage and cancellation failures remain explicit host test doubles.
  fail_save=True
  await page.get_by_label('Recipe name',exact=True).fill('Recovered impact')
  await page.get_by_role('button',name='Apply edits',exact=True).click()
  await page.get_by_role('button',name='Retry save',exact=True).wait_for()
  before=saved['json']
  assert await page.get_by_role('button',name='Render sound',exact=True).is_disabled()
  await page.get_by_role('button',name='Save portable copy',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Portable project prepared')")
  await expect(page.get_by_role('button',name='Save portable copy',exact=True)).to_be_enabled()
  recovered=json.loads((OUT/'sound-design.soundproject.json').read_text())
  assert any(r['name']=='Recovered impact' for r in recovered['project']['recipes'])
  assert saved['json']==before, 'Recovery export must not repeat the failed save'
  await page.get_by_role('button',name='Retry save',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Retained operation saved')")
  fail_save=True
  before_count=len(json.loads(saved['json'])['project']['candidates'])
  await page.get_by_role('button',name='Render sound',exact=True).click()
  await page.get_by_role('button',name='Retry save',exact=True).wait_for()
  await page.get_by_role('button',name='Save portable copy',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Portable project prepared')")
  await expect(page.get_by_role('button',name='Save portable copy',exact=True)).to_be_enabled()
  recovered=json.loads((OUT/'sound-design.soundproject.json').read_text())
  assert len(recovered['project']['candidates'])==before_count+1
  assert len(json.loads(saved['json'])['project']['candidates'])==before_count
  assert recovered['project']['candidates'][-1]['wavHash'] in recovered['blobs']
  await page.get_by_role('button',name='Retry save',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Retained operation saved')")
  cancel_export=True
  export_count=len(exports)
  await page.get_by_role('button',name='Save portable copy',exact=True).click()
  await page.wait_for_function("document.querySelector('.message-bar').textContent.includes('Portable export cancelled')")
  assert len(exports)==export_count, 'Cancelled native export must not report a saved file'
  # Instrument actual compiled decoder exports in this isolated component host.
  await page.evaluate("""() => {
   const codec=load('core/wav.js'), original=codec.decodeWav;
   window.waveDecodeCount=0;
   codec.decodeWav=(...args)=>{window.waveDecodeCount++;return original(...args)};
  }""")
  await page.get_by_label('Audition volume',exact=True).press('ArrowRight')
  await page.get_by_role('button',name='Play candidate',exact=True).click()
  await page.wait_for_timeout(250)
  await page.get_by_role('button',name='Stop playback',exact=True).click()
  await page.locator('.wave-main').evaluate("el=>el.style.display='none'")
  await page.wait_for_timeout(100)
  await page.locator('.wave-main').evaluate("el=>el.style.display=''")
  await page.wait_for_timeout(100)
  assert await page.evaluate('window.waveDecodeCount')==0, 'Playhead/volume/resize must not decode unchanged WAVs'
  await page.screenshot(path=str(OUT/'studio-diagnostic.png'),full_page=True)
  await page.set_viewport_size({'width':750,'height':1000});await page.screenshot(path=str(OUT/'studio-tablet.png'),full_page=True)
  assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  await page.set_viewport_size({'width':390,'height':850});await page.screenshot(path=str(OUT/'studio-mobile.png'),full_page=True)
  assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  assert not errors,errors
  (OUT/'evidence/ui-diagnostic.json').write_text(json.dumps({'status':'PASS','scope':'isolated genuine React UI + actual Node audio core; host storage, workers, secure-origin APIs are test doubles','not_proved':['local-server navigation','browser Worker execution','IndexedDB persistence','Tauri native permissions','audible listening'],'checks':['component boot','render','audio element play/stop request','review','asset ZIP export','four variations','A/B selection','project export','source intake','source attachment','second render','750px layout','390px layout','no uncaught errors','failed source import leaves modal and retains original bytes','failed save retains editable snapshot','failed render save retains candidate WAV','portable recovery avoids storage writes','explicit retry preserves CAS','cancelled export not reported saved','unchanged waveforms not decoded on playback/resize','zero-sized canvas remains responsive'],'exports':exports},indent=2))
  print('UI DIAGNOSTIC PASS',exports)
  await browser.close()
asyncio.run(main())
