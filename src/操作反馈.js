'use strict';

// 两个窗口共用的说明页落款，随正文滚动。
const guideCredit=`<div class="guideCredit">
  <span class="creditMark" aria-hidden="true">
    <img class="creditDragon" alt="" width="26" height="20" src="data:image/webp;base64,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">
  </span>
  <span lang="en">AncientPot × GPT</span>
  <span>共同设计与开发</span>
</div>`;

// 只拆分明确提供的键位。文件名、链接说明和其他用户文本始终按原样显示。
function keycaps(chord){
  const combo=document.createElement('span');
  combo.className='keyCombo';
  const names={Control:'Ctrl',Escape:'Esc',Click:'单击',Space:'空格'};
  for(const part of chord.split(/\s*\+\s*/)){
    if(!part)continue;
    if(combo.childElementCount)combo.append(' + ');
    const key=document.createElement('kbd');
    key.textContent=names[part]||part;
    combo.append(key);
  }
  return combo;
}
function keyHTML(chord){return keycaps(chord).outerHTML}

function hintShortcut(owner){
  const {shortcut,tipKeys}=owner.dataset;
  if(shortcut)return shortcuts.label(shortcut);
  if(tipKeys==='source')return typeof docSettings==='undefined'?'Alt+Click':docSettings.get('source');
  return tipKeys||owner.getAttribute('aria-keyshortcuts')||'';
}

// 图标复用无障碍名称，其余提示由 data-tip 显式指定，不读取正文、账号或密码。
function bindHoverHints(hint){
  const caption=hint.querySelector('.hintLabel'),detail=hint.querySelector('.hintDetail');
  const selector='[data-tip],button.icon[aria-label]';
  const firstDelay=180,nextDelay=55;
  let owner,timer,quickUntil=0;
  // 列表按需重绘，指针未移动时原按钮也可能已被卸载。
  const visibility=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.target===owner&&!e.isIntersecting))hide();
  });
  const changes=new MutationObserver(show);
  function hide(continueHover=false){
    if(!continueHover)quickUntil=0;
    if(!owner)return;
    const previous=owner;
    owner=null;
    clearTimeout(timer);
    // 划过时只取消等待。真正看过提示后，短时间内查看相邻按钮才加速。
    if(hint.getAttribute('aria-hidden')==='true')return;
    if(continueHover)quickUntil=performance.now()+420;
    visibility.disconnect();
    changes.disconnect();
    if(previous.getAttribute('aria-describedby')===hint.id)previous.removeAttribute('aria-describedby');
    hint.setAttribute('aria-hidden','true');
  }
  function show(){
    if(!owner?.isConnected||!owner.matches(':hover'))return hide();
    const label=owner.getAttribute('aria-label');
    const text=owner.dataset.tip||label;
    if(!text)return hide();
    const shortcut=hintShortcut(owner);
    hint.classList.toggle('compact',owner.id==='storage');
    if(caption.textContent!==text)caption.textContent=text;
    detail.replaceChildren();
    if(shortcut)detail.append(keycaps(shortcut));
    if(owner.dataset.tipAction)detail.append(owner.dataset.tipAction);

    const rect=owner.getBoundingClientRect(),gap=7,margin=10;
    const width=hint.offsetWidth,height=hint.offsetHeight;
    const clamp=(x,max)=>Math.max(margin,Math.min(x,max-margin));
    const above=rect.top>=height+gap+margin;
    const x=Math.round(clamp(rect.left+(rect.width-width)/2,innerWidth-width));
    const y=Math.round(clamp(above?rect.top-height-gap:rect.bottom+gap,innerHeight-height));
    hint.style.transform=`translate(${x}px,${y}px)`;
    hint.setAttribute('aria-hidden','false');
    if((text!==label||owner.dataset.tipAction)&&!owner.hasAttribute('aria-describedby'))owner.setAttribute('aria-describedby',hint.id);
    visibility.observe(owner);
    changes.observe(owner,{attributeFilter:['aria-label','data-tip','aria-keyshortcuts','data-shortcut','data-tip-keys','data-tip-action']});
  }
  root.addEventListener('pointerover',e=>{
    if(e.pointerType==='touch'||e.buttons)return;
    const next=e.target.closest(selector);
    if(!next||next===owner||next.contains(e.relatedTarget))return;
    hide(true);
    owner=next;
    timer=setTimeout(show,performance.now()<quickUntil?nextDelay:firstDelay);
  });
  root.addEventListener('pointerout',e=>{
    if(owner&&!owner.contains(e.relatedTarget))hide(!!e.relatedTarget);
  });
  for(const event of ['pointerdown','pointercancel','keydown','scroll','resize','blur'])
    window.addEventListener(event,()=>hide(),true);
  return hide;
}

function bindFeedback(){
  const toastBox=$('#toast'),hoverHint=$('#hoverHint'),locate=$('#locate');
  const hideHoverHint=bindHoverHints(hoverHint);
  let toastHandle;
  function hideToast(){
    clearTimeout(toastHandle);
    toastBox.inert=true;
    locate.onclick=null;
  }
  // 模态框会屏蔽外部控件。提示跟随当前界面，始终脱离文档流。
  function syncFeedbackHost(){
    const host=photos.viewer.open?photos.viewer:modal.open?modal:root;
    if(toastBox.parentNode===host)return;
    hideToast();
    hideHoverHint();
    host.append(hoverHint,toastBox);
  }
  function toast(text,canUndo=false,item){
    syncFeedbackHost();
    clearTimeout(toastHandle);
    $('#toast span').textContent=text;
    $('#undo').hidden=!canUndo;
    locate.hidden=!item;
    locate.onclick=item?()=>{
      hideToast();
      if(item.state!=='open'||!current().items.includes(item))return;
      folded.delete(item.priority);
      if(view!=='pool'||selected||$search.value||root.classList.contains('searching'))go('pool');
      else if(!listRenderer.findRow(item.id))paintList();
      listRenderer.reveal(item,true);
    }:null;
    toastBox.inert=false;
    toastHandle=setTimeout(hideToast,item?3000:canUndo||text.length>15?2200:1300);
  }
  $('#undo').onclick=undoHistory.undo;
  modal.addEventListener('pointerdown',e=>{
    if(!toastBox.contains(e.target))hideToast();
  });
  return {toast,hideToast,syncFeedbackHost};
}
