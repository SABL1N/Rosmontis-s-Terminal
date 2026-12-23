'use strict';

// 复用主界面的弹出菜单。保留编辑器焦点，复制、剪切、粘贴仍由 CodeMirror 处理。
function bindDraftSelection(area,getEditor){
  const active=()=>$menu.dataset.anchor==='draft';
  function dismiss(){if(active())closeMenu()}
  area.addEventListener('contextmenu',e=>{
    const editor=getEditor();
    if(!editor||editor.composing||!editor.contentDOM.contains(e.target))return;
    const text=selectedMarkdown(editor);
    if(!text.trim()){dismiss();return}
    e.preventDefault();
    openContextMenu(editor.contentDOM,e.clientX,e.clientY,`
      <button class="option" data-store="task">${icon('stack')}存为待办</button>
      <button class="option" data-store="text">${icon('bookmark')}存入文本存储</button>`);
    for(const button of $menu.querySelectorAll('[data-store]')){
      button.onmousedown=event=>event.preventDefault();
      button.onclick=()=>{
        closeMenu(true);
        openEntryEditor({isPrompt:button.dataset.store==='text',initialText:text});
      };
    }
  },true);
  area.addEventListener('keydown',e=>{
    if(!active())return;
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      e.preventDefault();
      $menu.querySelector(e.key==='ArrowUp'?'button:last-child':'button').focus();
    }else if(e.key!=='Escape')dismiss();
  },true);
  area.addEventListener('scroll',dismiss,true);
  window.addEventListener('blur',dismiss);
}
