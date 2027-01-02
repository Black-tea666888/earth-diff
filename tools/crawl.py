# Presses every button, menu and slider on the given pages and reports script errors, missing files, overflow,
# "undefined"/"NaN" on screen and, in English, untranslated text. Needs Python playwright and Chrome.
#   python3 tools/crawl.py 8971 pz "index.html;rank.html;hazard.html"      (pz/pe = phone, dz/de = wide; z = Chinese, e = English)
# "page@javascript" runs the script first, e.g. to open a result. A page is loaded again whenever its view changes,
# so a control is never tested in a state left behind by another one. Lines starting with ! are findings.
import asyncio,subprocess,sys,os,re,json,collections
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PORT=int(sys.argv[1]); CFG=sys.argv[2]; PAGES=sys.argv[3].split(';')
w,h,m,lang={'pz':(390,844,True,'zh'),'de':(1280,800,False,'en'),'pe':(360,700,True,'en'),'dz':(1280,800,False,'zh')}[CFG]
INIT="sessionStorage.setItem('earth-diff-splash','1');localStorage.setItem('earth-diff-region','tw');localStorage.setItem('earth-diff-lang','%s');window.print=()=>{};window.open=()=>null;window.alert=()=>{};window.confirm=()=>false;navigator.share=undefined;HTMLInputElement.prototype.showPicker=()=>{};"%lang
LIST="""(()=>{const out=[],seen={};for(const e of document.querySelectorAll('button,summary,[role=button],[role=tab],select,input[type=checkbox],input[type=radio],input[type=range]')){
 const r=e.getBoundingClientRect(),s=getComputedStyle(e);const nat=e.matches('.native-hidden')&&e.parentElement.offsetParent;if(!nat&&(!r.width||s.visibility=='hidden')||e.disabled||e.closest('[hidden]'))continue;
 const own=e.id||e.dataset.m||e.dataset.k||e.dataset.f||'';const kind=e.tagName+(e.id?'#'+e.id:'')+'.'+(e.className.baseVal??e.className).toString().split(' ')[0]+own+'<'+(e.parentElement.id||String(e.parentElement.className).split(' ')[0]);seen[kind]=(seen[kind]||0)+1;if(seen[kind]>3)continue;
 const txt=(e.tagName=='SELECT'?e.id:(e.innerText||e.getAttribute('aria-label')||e.value||'')).trim().slice(0,30);
 const peers=[...document.querySelectorAll(e.tagName)].filter(x=>(x.tagName=='SELECT'?x.id:(x.innerText||x.getAttribute('aria-label')||x.value||'')).trim().slice(0,30)==txt);
 out.push({tag:e.tagName,txt,nth:peers.indexOf(e),kind,n:e.tagName=='SELECT'?e.options.length:0})}return out})()"""
ACT="""async([t,k])=>{const e=[...document.querySelectorAll(t.tag)].filter(x=>(x.tagName=='SELECT'?x.id:(x.innerText||x.getAttribute('aria-label')||x.value||'')).trim().slice(0,30)==t.txt)[t.nth];if(!e)return 'gone';
 const ev=n=>e.dispatchEvent(new Event(n,{bubbles:true}));
 if(t.n){if(e.options[k].disabled)return 'skip';e.selectedIndex=k;ev('input');ev('change')}
 else if(e.type==='range'){for(const v of [e.min,e.max,(+e.min+ +e.max)/2]){e.value=v;ev('input');ev('change')}}else e.click();return 'ok'}"""
OPEN="document.querySelectorAll('details').forEach(d=>d.open=true);if(!document.querySelector('.sky-chips.open'))document.querySelector('.chip-now')?.click();if(document.querySelector('.gd')?.hidden)document.querySelector('.gd-b')?.click()"
VIEW="[...document.querySelectorAll('#skyWrap,.tr,#sky,#solid,#result,#form,.panel>*')].map(e=>+!!e.offsetParent).join('')"
STATE="""((en)=>{const bad=[],tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(tw.nextNode()){const t=tw.currentNode,p=t.parentElement;if(!p||['SCRIPT','STYLE','NOSCRIPT','OPTION'].includes(p.tagName)||!p.offsetParent)continue;const x=t.data.trim();
 if(/\\b(undefined|NaN|null|Infinity)\\b|\\[object/.test(x))bad.push('BADTEXT '+x.slice(0,60));
 if(en&&/[\\u4e00-\\u9fff]/.test(x)&&!/中文/.test(x)&&!p.closest('[lang^=zh],.leaflet-control-attribution'))bad.push('ZH '+(p.className||p.tagName)+': '+x.slice(0,40))}
 const o=document.documentElement.scrollWidth-innerWidth;if(o>1)bad.push('OVERFLOW '+o);return bad})"""
async def main():
    srv=subprocess.Popen([sys.executable,'-m','http.server',str(PORT)],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); await asyncio.sleep(1)
    B=f'http://localhost:{PORT}/'; found=collections.OrderedDict(); 
    def rep(page,act,msg): found.setdefault((page.split('?')[0],msg),act)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        for spec in PAGES:
            u,_,prep=spec.partition('@')
            cur=['load']; clicks=0; loads=0
            opened=[False]
            async def fresh():
                c=await b.new_context(viewport={'width':w,'height':h},service_workers='block',is_mobile=m,has_touch=m,permissions=['geolocation'],geolocation={'latitude':24.15,'longitude':120.68}); q=await c.new_page()
                async def rt(r):
                    await (r.continue_() if r.request.url.startswith((B,'blob:','data:')) else r.abort())
                await q.route('**/*',rt); await q.add_init_script(INIT)
                q.on('pageerror',lambda e:rep(spec[:50],cur[0],'PAGEERROR '+str(e)[:200])); q.on('dialog',lambda d:asyncio.ensure_future(d.dismiss()))
                q.on('console',lambda x:rep(spec[:50],cur[0],x.type.upper()+' '+x.text[:200]) if x.type in('error','warning') and not re.search('Failed to load|ERR_FAILED|ReadPixels|GPU|GSI|Failed to fetch',x.text) else None)
                q.on('response',lambda r:rep(spec[:50],cur[0],f'HTTP{r.status} '+r.url.replace(B,'')[:90]) if r.status>=400 else None)
                await q.goto(B+u); await q.wait_for_timeout(4500)
                if opened[0]: await q.evaluate(OPEN); await q.wait_for_timeout(500)
                if prep: await q.evaluate(prep); await q.wait_for_timeout(3000)
                return c,q
            c,q=await fresh(); start=q.url.split('#')[0]
            async def check(act):
                try:
                    for x in await q.evaluate(f"({STATE})({'true' if lang=='en' else 'false'})"): rep(spec[:50],act,x)
                except Exception as e: pass
            await check('load')
            done=set()
            for rnd in range(3):
                items=await q.evaluate(LIST); base=await q.evaluate(VIEW); gone=0
                todo=[x for x in items if (x['kind'],x['txt'],x['nth']) not in done]
                for it in todo[:80]:
                    done.add((it['kind'],it['txt'],it['nth'])); cur[0]=f"{it['kind']} 「{it['txt']}」"
                    if re.search('langBtn|ed-lang|lang-btn|google|print',it['kind']+it['txt'],re.I): continue
                    for k in (range(0,it['n'],max(1,it['n']//7)) if it['n'] else [0]):
                        try:
                            r=await q.evaluate(ACT,[it,k]); gone+=r=='gone'; clicks+=r=='ok'; await q.wait_for_timeout(450)
                        except Exception as e: await q.wait_for_timeout(1000)
                        away=q.url.split('#')[0].split('?')[0]!=start.split('?')[0]
                        if not away: await check(cur[0])
                        if away or await q.evaluate(VIEW)!=base: loads+=1; await c.close(); c,q=await fresh(); base=await q.evaluate(VIEW)
                # open the folded parts, then look for what that uncovered
                if rnd==0:
                    opened[0]=True; await q.evaluate(OPEN); await q.wait_for_timeout(600)
                if rnd==1: await q.evaluate("document.querySelector('.ed-tabs button')?.click()"); await q.wait_for_timeout(600)
            await q.wait_for_timeout(1500); print(f'{CFG} {spec[:60]}: {sum(1 for x in done if 'SELECT' in x[0])} menus, {clicks} actions, {loads} reloads, gone {gone}',flush=True); await c.close()
        await b.close()
    srv.terminate()
    for (pg,msg),act in found.items(): print('!',CFG,pg,'|',act,'|',msg)
asyncio.run(main())
