'use strict';

function priorityButtons(active,owner=current()){
  // Pn 始终可选，保存或在输入栏选用时才实际创建分组。
  const custom=owner.taskGroups.filter(g=>g.name);
  return [...levels,...custom.map(g=>g.id)].map(id=>{
    const label=esc(titleOf(id,owner));
    return `<button class="pChoice" data-level="${id}" data-tip aria-label="${label}" aria-pressed="${id===active}" style="${priorityStyle(id,owner)}"><bdi class="truncate">${label}</bdi></button>`;
  }).join('');
}
function priorityKey(e){
  if(!e.target.matches?.('.pChoice[data-level]')||e.ctrlKey||e.altKey||e.metaKey||!e.key.startsWith('Arrow'))return;
  const buttons=[...e.target.parentElement.children],index=buttons.indexOf(e.target);
  const grid=e.target.parentElement.matches('#menu,.taskChoices')||$('#priorityToggle')?.offsetWidth;
  const backward=e.key==='ArrowUp'||e.key==='ArrowLeft';
  let step=1;
  if(grid&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
    // P0～P9 每行五个，未分组及自定义分组各占一行。
    if(index>=1&&index<=10)step=backward?Math.min(index,5):Math.min(11-index,5);
  }
  e.preventDefault();
  buttons[(index+(backward?-step:step)+buttons.length)%buttons.length].focus();
}
function showDialog(title,body,cls=''){
  vault.hide();
  releaseEditor();
  closeMenu();hideToast();modal.className=cls;
  modal.innerHTML=`<div class="dialogHead"><h2 id="dialogTitle">${esc(title)}</h2><button class="icon" data-act="closeDialog" aria-label="关闭">${icon('close')}</button></div>${body}`;
  modal.setAttribute('aria-labelledby','dialogTitle');modal.showModal();
  syncFeedbackHost();
}
let editing=null;
function releaseEditor(){
  editing?.dispose();
  editing=null;
}
const cancelBtn='<button class="btn" data-act="cancel">取消</button>';

// 密码框保持遮罩。只复制用户选中的部分，剪贴板写入失败或选区变化时不执行删除。
async function copyPasswordSelection(field,cut){
  const {selectionStart:start,selectionEnd:end}=field;
  if(start===end)return;
  const selected=field.value.slice(start,end);
  try{await desktopApp.writeText(selected,true)}
  catch{
    if(field.isConnected&&modal.open)toast('复制失败，请重试');
    return;
  }
  if(!cut||!modal.open||document.activeElement!==field||editing?.saving)return;
  if(field.selectionStart!==start||field.selectionEnd!==end||field.value.slice(start,end)!==selected)return;
  // 用编辑命令保留 Ctrl+Z 撤销历史和表单的 input 事件。
  if(!document.execCommand('delete'))toast('已复制，未剪切');
}

function bindDialog() {
  root.addEventListener('keydown',priorityKey);
  // 仅使用本次粘贴事件提供的文本，无需申请读取系统剪贴板的权限。
  modal.addEventListener('paste',e=>{
    const field=e.target;
    if(!field.matches('input[type=password]')||document.activeElement!==field||editing?.saving)return;
    const text=e.clipboardData?.getData('text/plain').replace(/[\r\n]/g,'');
    if(text&&document.execCommand('insertText',false,text))e.preventDefault();
  });
  modal.addEventListener('keydown',e=>{
    if(!editing||discardDialog.open||e.isComposing||e.keyCode===229||editing.editor?.composing)return;
    const chord=shortcuts.chord(e);
    if((e.target.matches('input[type=password],#credPassword')||e.target.id==='credAccount'&&$('#hideAccount')?.checked)&&(chord==='Ctrl+C'||chord==='Ctrl+X')){
      e.preventDefault();
      if(e.isTrusted&&!e.repeat&&!editing.saving&&e.target===document.activeElement)
        copyPasswordSelection(e.target,chord==='Ctrl+X');
      return;
    }
    if(e.target.id==='promptTitle'&&chord==='Enter'){
      e.preventDefault();
      if(!e.repeat)editing.editor.focus();
      return;
    }
    if(chord!==shortcuts.get('editSave'))return;
    if(e.target.closest('button')&&e.key==='Enter'&&!e.ctrlKey&&!e.altKey)return;
    e.preventDefault();e.stopPropagation();
    if(!e.repeat)$('#editSave').click();
  },true);
  modal.addEventListener('cancel',e=>{
    if(modal.dataset.saving){e.preventDefault();return}
    if(editing){e.preventDefault();dismissDialog(true)}
  });
  modal.onclose=()=>{
    if(modal.open)return;
    syncFeedbackHost();
    releaseEditor();
    modal.replaceChildren();
  };
  // 确认框单独打开，保留编辑器的光标、选区和撤销历史。
  $('#keepEditing').onclick=()=>discardDialog.close();
  $('#discardChanges').onclick=()=>{discardDialog.close();modal.close()};
  discardDialog.onclose=()=>{
    if(modal.open&&!discardDialog.open)editing?.focus();
  };
  for(const dialog of [modal,discardDialog]){
    dialog.addEventListener('click',e=>{
      if(e.target!==dialog)return;
      const r=dialog.getBoundingClientRect();
      if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return;
      if(dialog===discardDialog)dialog.close();
      else dismissDialog();
    });
  }
}

// 点击关闭或按 Esc 时确认，点遮罩或收到退出请求时保留未保存的编辑。
function dismissDialog(confirmDiscard=false){
  if(modal.dataset.saving||editing?.saving)return;
  if(!editing||!editing.changed()){
    modal.close();
  }else if(confirmDiscard){
    vault.hide();
    hideToast();
    discardDialog.showModal();
  }
}

function ask(title,body,ok,cb,danger=false,cls=''){
  showDialog(title,`<div class="dialogBody">${esc(body)}</div><div class="actions">${cancelBtn}<button class="btn ${danger?'danger':'primary'}" id="confirm">${esc(ok)}</button></div>`,cls);
  $('#confirm').onclick=()=>{modal.close();cb()};
  if(!danger)$('#confirm').focus();
}
function confirmQuit(exit,problemText=''){
  // 普通退出用回车确认。保存失败时默认取消，避免回车丢弃数据。
  showDialog(problemText?'仍有未保存的修改':'确定退出应用？',`
    ${problemText?`<div class="dialogBody" role="alert">${esc(problemText)} 退出后这些修改将丢失。</div>`:''}
    <div class="actions">
      <button class="btn" data-act="cancel" ${problemText?'autofocus':''}>取消</button>
      <button class="btn ${problemText?'danger':'primary'}" id="confirm" ${problemText?'':'autofocus'}>${problemText?'放弃并退出':'退出'}</button>
    </div>`,'quitDialog');
  $('#confirm').onclick=()=>{modal.close();exit()};
}

function projectEditor(create){
  showDialog(create?'新建项目':'重命名项目',`<input id="projectName" class="field" aria-label="项目名称" maxlength="60" placeholder="输入项目名称" value="${create?'':esc(current().name)}">
    <div class="actions">${cancelBtn}<button class="btn primary" id="saveProject">${create?'创建':'保存'}</button></div>`);
  const field=$('#projectName');field.select();field.focus();
  field.oninput=hideToast;
  const submit=()=>{
    const s=field.value.trim();
    if(!s||db.projects.some(p=>p.name===s&&(create||p.id!==db.activeId))){
      toast(s?'项目名称已存在':'请填写项目名称');field.focus();return;
    }
    modal.close();
    if(!create&&s===current().name)return;
    if(create){const p=project(s);db.projects.push(p);switchProject(p.id);if(view==='pool')focusCapture()}
    else{current().name=s;render();desktopApp.persist();drawer(false)}
    toast(create?'项目已创建':'项目已重命名');
  };
  $('#saveProject').onclick=submit;
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit()}};
}
function importBackup(text){
  try{
    const imported=parse(text);
    const unchanged=desktopApp.trackRevision();
    const list=imported.projects,total=list.reduce((n,p)=>n+p.items.length,0);
    const added=promptsToImport(db.prompts,imported.prompts);
    const additions=credentialsToImport(db,imported);
    const {groups,credentials,trash}=additions;
    const vaultNote=[groups.length&&`${groups.length} 个账密分类`,credentials.length&&`${credentials.length} 条加密账密`].filter(Boolean).join('、');
    const note=(imported.prompts.length?`另添加 ${added.length} 条文本，跳过重复内容。`:'')+
      (imported.textGroups.length?'同名文本分类自动合并。':'');
    const suffix=documentSuffix(db.documentDraft,imported.documentDraft);
    const draftNote=suffix?(db.documentDraft?'备份中的草稿会追加到现有草稿末尾。':`将导入${titleOf('draft')}。`):'';
    const deleted=trash.length?`另有 ${trash.length} 项将放入回收站。`:'';
    const hasEntries=credentials.length||trash.some(t=>t.kind==='credential');
    const protection=hasEntries&&imported.vaultLock!==db.vaultLock?
      (db.vaultLock?'导入的账密将使用当前二级密码保护。':'当前文件未开启二级密码，导入的账密仅使用 Windows 账户加密。'):'';
    ask('合并导入',`将添加 ${list.length} 个项目、${total} 条记录。同名项目自动编号。${draftNote}${vaultNote?'将添加 '+vaultNote+'。':''}${note}${deleted}${protection}`,'导入',async()=>{
      try{
        if(!await vaultAccess.prepareImport(additions,imported.vaultLock))return;
        if(!unchanged()){toast('内容已变化，请重新导入');return}
      }catch(e){toast(e.message);return}
      const next = appendProjects(db, imported, additions, added);
      undoHistory.reset(false);
      appendDocumentDraft(suffix);
      switchProject(next);toast('已导入 '+list.length+' 个项目');
    });
  }catch{toast('无法读取，请选择本工具导出的 JSON 备份')}
}

function showHelp(){
  // 只用正文、图标和按键示例，避免在说明中生成可操作的控件。
  const key=keyHTML;
  const binding=id=>key(shortcuts.label(id));
  const ui=(label,name='')=>`<span class="guideRef">${name?icon(name):''}${esc(label)}</span>`;
  const symbol=(name,label)=>`<span class="guideSymbol" role="img" aria-label="${esc(label)}">${icon(name)}</span>`;
  const topics=[
    ['记录整理',[
      ['快速记录',`按 ${binding('submit')} 记录，按 ${binding('newline')} 换行。记录后点提示中的 ${ui('定位')} 可跳到新条目。`],
      ['选择分组',`输入 P0～P9、分组名或快捷前缀后按 ${key('空格')}，前缀会变成标签。缺少的 P 级会自动创建。点标签可换组，按 ${binding('clearPriority')} 可在正文开头清除标签。`],
      ['管理分组',`在列表底部点 ${ui('新建分组','plus')}。点组名编辑或删除，点 ${symbol('plus','加号')} 直接记录。空组保留，删除组时任务移到「未分组」。每个项目单独管理。`],
      ['编辑',`悬停在截断的正文上可预览。点正文修改，按 ${binding('editSave')} 保存。异常退出后，可在下次启动时继续上次编辑。`],
      ['字数','快速记录、临时草稿和编辑窗口实时统计正文原文。标题、空白和本地图片引用不计入字数。'],
      ['Markdown',`正文随输入自动排版。将光标移入文字可修改格式标记，按住 ${key('Ctrl')} 点击链接可打开网页。`],
      ['插入图片',`点 ${symbol('image','插入图片')} 选择本地图片。需求、临时草稿和文本只保存原图路径，备份不包含图片。原图移动后，点「资源丢失」旁的「重新选择」可修复引用。`],
      ['调整图片',`拖动图片边缘可等比缩放。光标在图片右侧时，按 ${key('Backspace')} 或 ${key('Delete')} 移除引用，原图保留。`],
      ['查看图片',`点图片右上角的放大按钮或条目右侧的 ${symbol('image','查看图片')} 看大图。滚轮缩放，拖动查看，点 ${ui('打开目录','folder')} 定位原图。`],
      ['复制图片',`在大图里点 ${symbol('copy','复制图片')} 或按 ${key('Ctrl + C')} 复制原图。复制正文时会带上图片，缺图时可跳过缺图或仅复制文字。`],
      ['排序',`拖动正文或左侧点阵 ${symbol('dots','拖动手柄')} 排序或换组。在折叠的组名上停留片刻可展开，靠近上下边缘会滚动。自定义组名也能拖动，「未分组」固定在末尾。`],
      ['交换待办','把一个优先级组的标题拖到另一个优先级组上，交换两组待办。组名和顺序保持不变。'],
      ['进度',`点左侧 ${symbol('start','开始处理')} 开始处理，点右侧 ${symbol('checked','完成')} 标记完成。点左侧状态图标可恢复待办。`],
      ['批量操作',`在「${titleOf('done')}」点 ${ui('全部完成','checked')} 完成所有进行中的任务。在「${titleOf('archive')}」点 ${ui('一键回收','trash')} 将已完成任务移入回收站。仅影响当前项目，按 ${binding('undo')} 可整批撤销。`],
      ['复制',`点 ${symbol('copy','复制')} 复制全文。「${titleOf('done')}」和「${titleOf('archive')}」还可用 ${ui('复制清单','copy')} 复制当前列表。`],
      ['多选操作',`点 ${ui('多选操作','list')} 勾选条目，按 ${key('Ctrl + A')} 全选。在搜索结果中也可多选。点 ${ui('更多')} 可换组、更改进度或存入文本存储。`],
      ['合并复制',`选好后按 ${key('Ctrl + C')}。多条内容按列表顺序用 <code>---</code> 分隔。在「更多」中选 ${ui('组合复制')}，可把一条已存文本放在清单前。按住 ${key('Shift')} 选文本，可同时开始这些待办。`],
      ['复制并开始',`按住 ${key('Shift')} 点待办右侧的 ${symbol('copy','复制')}，或多选待办后按 ${key('Ctrl + Shift + C')}。复制成功后任务移入「正在进行」。`],
      ['撤销',`任务按项目撤销，公共内容跨项目生效。按 ${binding('undo')} 撤销，${key('Ctrl + Y')} 重做，合计保留最近 30 步。退出、切换文件或合并导入后清空。`]
    ]],
    ['项目搜索',[
      ['切换项目',`点项目名选择或${ui('新建','plus')}项目。可拖动项目排序，超过 7 个时可搜索。按 ${binding('nextProject')} 依次切换，快速记录时可接着输入。`],
      ['浏览位置',`切换项目会保留当前任务视图，其他页面返回全部待办。切回时恢复浏览位置和分组折叠状态，关闭程序或切换数据文件后重置。`],
      ['切换视图',`点标题旁的 ${symbol('down','下拉箭头')} 选择视图，按 ${binding('next')} 在${taskViewNames}之间循环。其他视图按此键返回全部待办。搜索或多选时先按 ${key('Esc')} 退出。`],
      [titleOf('draft'),`自动保存，所有项目共用。按 ${key('Ctrl + F')} 查找，按 ${key('Enter')} 看下一处。清空后可按 ${key('Ctrl + Z')} 撤销。选中文字后右键可存为待办或文本。`],
      ['账密存储',`所有项目共用。只填网站地址即可保存，标题默认为域名。填写账号或密码时需填写标题。点标题编辑，点 ${symbol('external','打开网站')} 打开网站。`],
      ['二级密码',`点顶部 ${symbol('unlock','设置二级密码')} 开启保护，点 ${symbol('lock','管理二级密码')} 修改或关闭。每次启动后，首次查看或复制隐藏内容、增删或修改账密时验证。可开启 5 分钟无操作后自动锁定。`],
      ['忘记密码','设置过找回问题，可用答案重设二级密码。否则只能清空当前文件的密码库，包括分类和回收站中的账密。此操作不可撤销。'],
      ['账密分类',`点分类名展开或折叠，点 ${symbol('edit','编辑分类')} 重命名或删除分类。删除分类后，账密移到「未分类」。`],
      ['账密排序',`拖动 ${symbol('dots','拖动排序')} 或账密标题排序，拖到其他分类即可移入。分类标题也能拖动排序。搜索时暂停排序。`],
      ['隐藏账号',`勾选「默认隐藏」后，账号和密码一样隐藏。点 ${symbol('eye','查看')} 可临时查看。隐藏的内容不参与搜索。`],
      ['复制账密',`点账号或密码可单独复制。点 ${symbol('copy','复制账号和密码')} 可分两行复制两者。可在二级密码设置中开启 60 秒后清除密码和隐藏账号。复制新内容后不会清除新内容。`],
      [titleOf('prompts'),`所有项目共用。点 ${ui('新建文本','plus')} 或按 ${binding('focus')} 新建。点标题编辑，点 ${symbol('copy','复制')} 只复制正文。`],
      ['文本分类',`悬停在文本上可在分类内置顶。可按最近使用排序，切回手动排序后可拖动换序、换分类。`],
      ['搜索范围',`点 ${symbol('search','搜索')} 或按 ${binding('search')} 搜索当前视图。选 ${ui('整个项目')} 搜索三种任务状态。选 ${ui('全部项目')} 按项目查看匹配任务，点状态图标定位原条目。`],
      ['跨项目整理',`多选任务后打开 ${ui('更多')}，可移动或复制到其他项目。自定义分组按名称匹配，无同名分组时放入未分组。`],
      ['回收站',`点侧栏顶部的 ${symbol('trash','回收站')} 打开回收站。点 ${symbol('restore','还原')} 还原条目。清空后可按 ${binding('undo')} 撤销。退出、切换文件或撤销记录失效后无法恢复。`]
    ]],
    ['悬浮窗口',[
      ['主题',`点侧栏顶部的 ${symbol('palette','主题与悬浮')}。开启 ${ui('动态主题')} 后，海岸风景随本地时间变色。关闭开关可恢复上次配色，点任一固定主题也能退出动态模式。`],
      ['收起样式',`在 ${ui('主题与悬浮')} 顶部点 ${ui('收起样式','cube')}，默认选龙泡泡，也可以选小人。点衣服换装，打开「小人管理」可导入 Spine 3.8 角色。两种样式的大小、帧率和待机开关独立保存。`],
      ['小人互动','打开待机动画后，移入小人可播放互动。导入的小人可另设点击动作，再点一次就会跳过动作并展开。导入的小人在左、右和顶部贴边探头。'],
      ['全屏避让',`${ui('主题与悬浮')} 中的 ${ui('全屏时自动隐藏')} 默认开启。同一屏幕的前台应用全屏时，窗口及悬浮角色隐藏，展开快捷键暂停。退出全屏或切回桌面后自动恢复。`],
      ['移动',`拖动顶部横条 <span class="guideGrip" role="img" aria-label="移动栏"></span> 或小人、龙泡泡 <svg class="guideDock" viewBox="0 0 54 44" aria-hidden="true"><use href="#dragonGuide"/></svg>，按 ${key('Esc')} 可取消拖动。双击顶部横条可收起。`],
      ['贴边','拖到屏幕左侧、右侧或顶部，松手后窗口自动展开。点窗口外部即可收起。'],
      ['任务栏','拖动小人时会逐渐转正，脚底贴到任务栏上方后松手即可行走。鼠标移到小人身上会触发一次互动，随后自动继续走，无需移开鼠标。请开启待机动画。导入的小人需要有 Move 动作。龙泡泡则在鼠标移开后开始走动。'],
      ['龙泡泡','眼睛会跟随鼠标，移入可让它抬手。右键交替播放「抱椒打盹」与「喷火喷嚏」，左键直接展开。关闭待机动画后仍可追踪鼠标和右键互动。'],
      ['收起与展开',`点 ${ui('收起','dock')} 隐藏窗口，点龙泡泡或小人展开。`+
        (shortcuts.label('toggle')?`在其他应用中按 ${binding('toggle')} 也可切换。快捷键展开后可直接输入，正在编辑时保留当前内容。`:'全局快捷键未启用，可在侧栏「快捷键」中更改。')],
      ['退出',`在主界面连按两次 ${key('Esc')}，或点侧栏的 ${symbol('power','退出应用')}。按 ${key('Enter')} 确认退出，按 ${key('Esc')} 取消。`]
    ]],
    ['数据备份',[
      ['Markdown',`点侧栏的 ${ui('Markdown 文件','document')} 打开文档或设置默认打开方式。默认按 ${key('Ctrl + Tab')} 切换标签，${key('Ctrl + W')} 关闭当前标签，${key('Ctrl + S')} 保存，${key('Ctrl + Shift + S')} 另存。文档不写入备忘录和备份。`],
      ['文档表格',`点单元格编辑，粘贴 Excel 区域可填入多格。拖动短线移动整行或整列，点短线后用「＋」插入，按 ${key('Delete')} 删除。`],
      ['自动保存','默认写入 EXE 同目录的 <code>data.json</code>。悬停在文件名上可查看路径和保存状态。写入失败时可重试或另存。'],
      ['自动备份','默认关闭。在本机为当前数据文件选择目录后，每天首次正式保存时备份，保留最近 7 份。从「备份历史」恢复会另存并切换到新文件，原文件和备份都会保留。'],
      ['切换文件','改用已有 JSON，下次启动仍用它。'],
      ['打开目录','在资源管理器中打开当前文件夹。'],
      ['另存并切换','将当前数据另存为新文件，随后使用新文件。原文件保留。'],
      ['快捷键',`在侧栏的 ${ui('快捷键','keyboard')} 修改或恢复默认。设置随数据文件保存，所有项目共用。`],
      ['导出备份','备份全部项目、草稿、账密、文本、回收站、主题和快捷键，不切换文件。'],
      ['账密保护','账密始终由当前 Windows 账户加密。启用二级密码后，密码和隐藏账号还受二级密码保护。之前导出的备份保留原保护设置。'],
      ['合并导入','同名项目自动编号，重复文本会跳过。不同的草稿会追加到现有草稿末尾。']
    ]]
  ];
  const tabs=topics.map(([title],i)=>
    `<button role="tab" id="guideTab${i}" aria-controls="guidePage${i}" aria-selected="${i===0}" tabindex="${i===0?0:-1}">${title}</button>`
  ).join('');
  const pages=topics.map(([,rows],i)=>
    `<div id="guidePage${i}" role="tabpanel" aria-labelledby="guideTab${i}" class="guideBody" tabindex="0" ${i?'hidden':'autofocus'}>
      <dl class="guideNotes">${rows.map(([label,description])=>
        `<dt>${esc(label)}</dt><dd>${description}</dd>`
      ).join('')}</dl>
      ${guideCredit}
    </div>`
  ).join('');
  showDialog('使用说明',`<div class="guideTabs" role="tablist" aria-label="说明分类">${tabs}</div>${pages}`,'guide manual');
  const buttons=all('.guideTabs button');
  function selectTab(active){
    for(const button of buttons){
      const show=button===active;
      button.setAttribute('aria-selected',String(show));
      button.tabIndex=show?0:-1;
      $('#'+button.getAttribute('aria-controls')).hidden=!show;
    }
  }
  for(const button of buttons)button.onclick=()=>selectTab(button);
  $('.guideTabs').onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    const next=e.key==='Home'?buttons[0]:e.key==='End'?buttons.at(-1):cycle(buttons,e.target,e.key==='ArrowRight');
    next.focus();selectTab(next);
  };
}

function bindEditPriority(owner){
  const toggle=$('#priorityToggle'),options=$('#priorities'),footer=$('#editFooter');
  footer.classList.toggle('hasCustom',!!options.querySelector('[data-level^="g-"]'));
  function collapse(){
    toggle.setAttribute('aria-expanded','false');
  }
  toggle.onclick=()=>{
    if(toggle.getAttribute('aria-expanded')==='true'){collapse();return}
    toggle.setAttribute('aria-expanded','true');
    const active=options.querySelector('[aria-pressed="true"]');
    active.focus({preventScroll:true});
    active.scrollIntoView({block:'nearest'});
  };
  footer.addEventListener('focusout',e=>{
    if(e.relatedTarget!==toggle&&!options.contains(e.relatedTarget))collapse();
  });
  footer.onkeydown=e=>{
    if(e.key==='Escape'&&toggle.getAttribute('aria-expanded')==='true'){
      e.preventDefault();collapse();toggle.focus();
    }
  };
  options.onclick=e=>{
    const choice=e.target.closest('button[data-level]');
    if(!choice)return;
    hideToast();
    editing.level=choice.dataset.level;
    for(const button of e.currentTarget.children)button.setAttribute('aria-pressed',String(button===choice));
    toggle.innerHTML=badge(editing.level,owner)+icon('down','sm');
    editing.snapshot();
    if(toggle.offsetWidth){collapse();toggle.focus({preventScroll:true})}
  };
}

function edit(t=null,attachment=null,initialGroup=t?.groupId||''){
  openEntryEditor({item:t,attachment,initialGroup,isPrompt:isPromptView(),owner:listing.owners?.get(t?.id)||current()});
}

// 草稿选段可以存到两种列表，编辑器的目标类型不依赖当前视图。
function openEntryEditor({item=null,attachment,initialGroup='',isPrompt,initialText='',owner=current(),recovery,onSaved}){
  const title=attachment?'新建需求':isPrompt?(item?'编辑文本':'新建文本'):(item?'编辑内容':'新建待办');
  const level=recovery&&!isPrompt&&(levels.includes(recovery.group)||customGroup(recovery.group,owner))?recovery.group:item?.priority??'inbox';
  const choices=isPrompt?textGroups.select(initialGroup):`
      <button id="priorityToggle" aria-controls="priorities" aria-expanded="false">${badge(level,owner)}${icon('down','sm')}</button>
      <div id="priorities" role="group" aria-label="任务分组">${priorityButtons(level,owner)}</div>`;
  showDialog(title,`
    ${isPrompt?'<input id="promptTitle" class="field" aria-label="文本标题" placeholder="标题" required>':''}
    <div id="editText" class="field markdownEditor"></div>
    <div id="editFooter">
      ${choices}
      <button class="btn primary" id="editSave" data-tip="保存" data-shortcut="editSave">保存</button>
    </div>`,isPrompt?'edit promptEdit':'edit');
  const name=$('#promptTitle'),category=$('#textGroup'),save=$('#editSave');
  const groupId=()=>category?.value||'';
  if(attachment)save.textContent='记录';
  const head=modal.querySelector('.dialogHead');
  head.querySelector('h2').insertAdjacentHTML('afterend',`<span id="editWords" class="wordCount"></span><button class="icon" id="editImage" aria-label="插入图片">${icon('image')}</button>`);
  if(name)name.value=recovery?.title??item?.title??'';
  if(category&&recovery)category.value=db.textGroups.some(g=>g.id===recovery.group)?recovery.group:'';
  let pending=recovery;
  function clearPending(){
    if(!pending||pending!==db.pendingEdit)return;
    delete db.pendingEdit;
    pending=null;
    desktopApp.persist(true);
  }
  function snapshot(){
    if(!editing?.changed()){clearPending();return}
    pending=db.pendingEdit={
      prompt:isPrompt,projectId:owner.id,id:item?.id||'',text:editor.state.doc.toString(),
      title:name?.value||'',group:isPrompt?groupId():editing.level
    };
    desktopApp.persist(true);
  }
  const editor=createMarkdownEditor($('#editText'),recovery?.text??item?.text??initialText,{
    label:isPrompt?'正文':'需求内容',hint:isPrompt?'输入正文…':'输入需求或提示词…',onChange(){validate();snapshot()}
  });
  editing={
    editor,doc:editor.state.doc,title:name?.value,priority:level,level,snapshot,
    changed(){return !!recovery||!editor.state.doc.eq(this.doc)||name?.value!==this.title||this.level!==this.priority||groupId()!==initialGroup},
    focus:()=>editor.focus(),dispose(){clearPending();editor.destroy()}
  };
  if(!isPrompt)bindEditPriority(owner);
  photos.bindPicker($('#editImage'),()=>photos.pickFor(editor));
  if(attachment)photos.insert(editor,attachment.path,attachment.at);
  // 只在打开时测量，输入和排版时弹窗大小保持不变。
  if(!item||attachment||editor.dom.querySelector('.md-photo')||editor.scrollDOM.scrollHeight>editor.scrollDOM.clientHeight)modal.classList.add('extended');
  if(name&&!item)name.focus();
  else editor.focus();
  function validate(){
    const body=editor.state.doc.toString();
    showWordCount($('#editWords'),body,editor);
    save.disabled=!body.trim()||!!name&&!name.value.trim();
    hideToast();
  }
  if(name)name.oninput=()=>{validate();snapshot()};
  if(category)category.onchange=snapshot;
  validate();
  save.onclick=()=>{
    const title=name?.value.trim(),priority=editing.level;
    const doc=editor.state.doc;
    // 只改标题或优先级时，保留导入数据原有的换行符。
    const text=item&&!recovery&&doc.eq(editing.doc)?item.text:doc.toString();
    clearPending();
    modal.close();
    if(isPrompt){textGroups.save(item,title,text,groupId());onSaved?.();return}
    if(attachment||!item){addTask({text,priority},{fromDraft:!item});return}
    if(text===item.text&&priority===item.priority)return;
    ensureTaskLevel(owner,priority);
    positions.foldsFor(owner).delete(priority);
    updateItem(item,{text,priority},'已保存修改',null,{owners:[owner.id]});
  };
}
