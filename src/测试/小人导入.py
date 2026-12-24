"""只测试小人管理界面和编解码，不向本机模型库写入数据。"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64, gzip, io, json, os, re, struct, zipfile

root = Path(__file__).resolve().parents[1]
def asset(match):
    tag = 'style' if match[1] else 'script'
    return '<'+tag+'>'+(root/(match[1] or match[2])).read_text(encoding='utf-8-sig')+'</'+tag+'>'
html = re.sub(r'<link rel="stylesheet" href="([\w.-]+\.css)">|<script src="([\w.-]+\.js)"></script>', asset, (root/'记忆终端.html').read_text(encoding='utf8'))
bridge = """<script>
window.chrome=window.chrome||{};
window.chrome.webview={
 addEventListener(_,handle){this.receive=handle},
 async postMessage(m){
   if(typeof m==='string'){window.lastPose=m;document.body.dataset.hasPose='1';return}
   const {id,cmd,data}=m;
   if(cmd==='playback')window.lastRate=data;
   if(cmd==='write')window.saved=data;
   const value=cmd.startsWith('model')?await native(cmd,data):null;
   if(id)this.receive({data:{id,value}});
 }
};
</script>"""
# 模拟接口也使用异步返回，避免页面尚未登记请求时回调。
bridge=bridge.replace('if(id)this.receive({data:{id,value}});','if(id)setTimeout(()=>this.receive({data:{id,value}}),0);')
pending=bytearray()
saved=[]
def native(cmd,data):
    if cmd=='modelList':return '[]'
    if cmd=='modelRead':
        n=struct.unpack_from('<I',pending)[0]
        size=struct.unpack_from('<I',pending,4+n)[0]
        if ',' not in data:
            return json.dumps({'profile':json.loads(pending[4:4+n]),'length':size})
        offset=int(data.split(',')[1])
        return base64.b64encode(pending[8+n+offset:8+n+min(size,offset+384*1024)]).decode()
    if cmd=='modelStart':
        pending.clear()
        return 'm'+'2'*32
    if cmd=='modelPart':
        pending.extend(base64.b64decode(data.split(',',1)[1]))
    if cmd=='modelDone':
        n=struct.unpack_from('<I',pending)[0]
        cfg=json.loads(pending[4:4+n])
        src=struct.unpack_from('<I',pending,4+n)[0]
        cache=gzip.decompress(pending[8+n+src:])
        magic,w,h=struct.unpack_from('<HHH',cache)
        assert magic==0x4d33 and len(cache)>w*h*4
        if os.environ.get('DUMP_MODELS'): (Path(os.environ['DUMP_MODELS'])/('model%d.memofigure'%len(saved))).write_bytes(pending)
        assert cfg["fixedScale"] is True
        saved.append((cfg,w,h))
        return data
    return 'ok'

def synthetic(page):
    # 不同骨骼名、两个图集页、两种皮肤和非标准动作名。
    images=page.evaluate("""()=>['#fe3b65','#2380dd'].map(color=>{
     const c=document.createElement('canvas');c.width=64;c.height=96;
     const g=c.getContext('2d');g.fillStyle=color;g.fillRect(2,2,60,92);
     g.fillStyle='white';g.fillRect(8,30,25,10);return c.toDataURL().split(',')[1]})""")
    atlas='';files=[]
    for i,png in enumerate(images):
        files.append({'name':f'page{i}.png','mimeType':'image/png','buffer':base64.b64decode(png)})
        atlas+=f'page{i}.png\nsize: 64, 96\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\npart{i}\n  rotate: false\n  xy: 0,0\n  size: 64,96\n  orig: 64,96\n  offset: 0,0\n  index: -1\n\n'
    d={'skeleton':{'spine':'3.8.99'},'bones':[{'name':'pivot'}],
       'slots':[{'name':'display','bone':'pivot','attachment':'box'}],
       'skins':[{'name':name,'attachments':{'display':{'box':{'path':'part'+str(i),'width':64,'height':96}}}} for i,name in enumerate(['default','Blue'])],
       'animations':{name:{'bones':{'pivot':{'rotate':[{'time':0,'angle':0},{'time':1,'angle':angle}]}}} for name,angle in [('Sway',10),('Spin',40)]}}
    return files+[{'name':'test.atlas','mimeType':'text/plain','buffer':atlas.encode()},
                  {'name':'test.json','mimeType':'application/json','buffer':json.dumps(d).encode()}]

if __name__=='__main__':
    with sync_playwright() as p:
        b=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'))
        t=b.new_page(viewport={'width':390,'height':740})
        t.set_default_timeout(15000)
        errors=[]
        t.on('pageerror',lambda e:errors.append(str(e)))
        t.expose_function('native',native)
        t.set_content(html.replace('<head>','<head>'+bridge))
        def start(files):
            t.evaluate('localModels.list()')
            t.set_input_files('#modelFiles',files)
            t.wait_for_selector('#modelFields',state='attached')
        def finish():
            count=len(saved)
            t.click('#saveModel')
            t.wait_for_selector('#localChoice:visible,.modelError:visible',timeout=60000)
            assert len(saved)==count+1, t.inner_text('.modelError')
            assert t.evaluate("$('#dialog').scrollWidth<=$('#dialog').clientWidth")
            return saved[-1]
        start([next((root/'小人').glob('*.skel'))])
        t.wait_for_selector('.modelError:visible')
        assert '.atlas' in t.inner_text('.modelError')
        packed=io.BytesIO()
        with zipfile.ZipFile(packed,'w',zipfile.ZIP_DEFLATED) as z:
            for f in (root/'小人').glob('build_char*'):z.write(f,'nested/'+f.name)
        start([{'name':'model.zip','mimeType':'application/zip','buffer':packed.getvalue()}])
        t.wait_for_selector('#rigAct0')
        assert t.input_value('#rigAct0')=='Relax' and t.input_value('#rigAct1')=='Interact'
        assert not t.locator('#modelFields [data-fit]').count() and t.locator('#modelEdges canvas').count()==3
        assert t.is_visible('#trimModel')
        t.fill('[data-param=x]','-38')
        assert t.input_value('[data-param=x]')=='-38'
        assert t.get_attribute('[data-param=zoom]','max')=='180'
        t.select_option('#rigAct2','Move')
        for hz in [30,60,120,90]:
            t.click(f'[data-preview-rate="{hz}"]')
            assert t.get_attribute(f'[data-preview-rate="{hz}"]','aria-pressed')=='true'
        t.fill('#rigPlayhead','0.25')
        assert t.get_attribute('#pauseModel','aria-pressed')=='true'
        t.click('#leftMark')
        t.fill('#spanEnd','1.25')
        t.press('#spanEnd','Tab')
        t.fill('#mixModel','320')
        t.uncheck('#swayModel')
        t.fill('#rigSpeed','135')
        t.click('[data-where="2"]')
        t.fill('[data-param=x]','15')
        t.click('#mirrorEdge')
        cfg,w,h=finish()
        assert cfg['starts']==[0,0,250] and cfg['ends']==[0,0,1250]
        assert cfg['blendMs']==320 and not cfg['sway']
        assert t.evaluate('window.lastRate')=='90,0'
        t.check('#showMeter')
        assert t.evaluate('window.lastRate')=='90,1'
        t.evaluate("""()=>chrome.webview.receive({data:{cmd:'rigStats',text:'89 FPS'}})""")
        assert t.inner_text('#performanceLast')=='89 FPS'
        t.evaluate("""()=>chrome.webview.receive({data:{cmd:'rigSolve',version:4,id:db.dockSkin,
          index:0,total:267,number:17,offset:240,amount:12}})""")
        t.wait_for_selector('body[data-has-pose]')
        header,seq,blob=t.evaluate('window.lastPose').split('|')
        assert header=='pose17' and seq=='17' and struct.unpack_from('<H',base64.b64decode(blob))[0]==12
        t.evaluate("()=>chrome.webview.receive({data:{cmd:'rigReset'}})")
        print('Clip trim, transition, FPS, meter and live curve segment beyond 180 OK')
        assert cfg['actions']==['Relax','Interact','Move'] and cfg['speed']==135
        assert cfg['loop']==[True,False,False]
        assert cfg['edgeMode']=='peek' and not cfg['whole'] and 'wholeEdges' not in cfg and cfg['trim'] and (w,h)==(736,736)
        assert cfg['edges'][0]['x']==-15
        t.evaluate("localModels.edit('m'+'2'.repeat(32))")
        t.wait_for_selector('#rigAct1')
        assert not t.locator('#modelFields [data-fit]').count() and t.locator('#modelEdges canvas').count()==3
        assert t.input_value('[data-param=x]')=='-15'
        t.click('#cancelModel')
        print('ZIP, .skel, WebP, interaction settings and three edge views OK')
        files=synthetic(t)
        start(files)
        t.wait_for_selector('#rigAct0')
        assert not t.locator('#modelFields [data-fit]').count() and t.locator('#modelEdges canvas').count()==3
        assert t.input_value('#rigAct0')=='Sway' and not t.is_visible('#trimModel')
        t.select_option('#rigSkin','Blue')
        t.select_option('#rigAct1','Spin')
        assert not t.locator('#loop1').count()
        t.wait_for_selector('[data-testclip="0"][aria-pressed=true]')
        for _ in range(2):
            t.click('[data-testclip="1"]')
            assert t.get_attribute('[data-testclip="1"]','aria-pressed')=='true'
            t.wait_for_selector('[data-testclip="0"][aria-pressed=true]',timeout=4000)
        t.click('[data-testclip="1"]')
        t.fill('#rigPlayhead','0.5')
        t.wait_for_timeout(1100)
        assert t.get_attribute('[data-testclip="1"]','aria-pressed')=='true'
        assert t.get_attribute('#pauseModel','aria-pressed')=='true'
        print('Hover returns to idle, replays on request, stays paused when scrubbing OK')
        cfg,w,h=finish()
        assert cfg['edgeMode']=='peek' and not cfg['whole']
        assert cfg['skin']=='Blue' and cfg['actions']==['Sway','Spin',''] and (w,h)==(64,192)
        print('JSON, PNG, multi-page atlas, alternate skin OK')
        files[-1]['buffer']=files[-1]['buffer'].replace(b'3.8.99',b'4.1.00')
        start(files)
        t.wait_for_selector('.modelError:visible')
        assert '4.1.00' in t.inner_text('.modelError') and len(saved)==2
        assert not errors,errors
        print('Missing files and incompatible versions rejected OK')
        dragon=io.BytesIO()
        with zipfile.ZipFile(dragon,'w',zipfile.ZIP_DEFLATED) as z:
            for f in (root/'龙泡泡'/'独立骨骼').glob('Dragon.*'):z.write(f,f.name)
        start([{'name':'Dragon.zip','mimeType':'application/zip','buffer':dragon.getvalue()}])
        t.wait_for_selector('#rigAct0')
        assert t.input_value('#rigAct0')=='Relax' and t.input_value('#rigAct1')=='Interact'
        t.select_option('#rigAct2','Move')
        assert not t.locator('#modelFields [data-fit]').count()
        cfg,w,h=finish()
        assert cfg['actions']==['Relax','Interact','Move'] and not cfg['whole'] and (w,h)==(320,256)
        assert not errors, errors
        print('PASS 独立龙泡泡 ZIP 重新导入、贴边预览与动作缓存')
        b.close()
