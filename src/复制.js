'use strict';

// 单条、清单和多选共用桌面剪贴板。账密复制失败时不把明文放进临时文本框。
async function copyText(text,message='已复制完整内容',sensitive=false,privateCopy=sensitive){
  try{
    await desktopApp.writeText(text,privateCopy);
  }catch{
    if(sensitive||modal.open||!message)toast('复制失败，请重试');
    else{
      showDialog('请手动复制',`<textarea readonly id="manual" class="field" rows="7">${esc(text)}</textarea>`);
      $('#manual').select();
    }
    return false;
  }
  if(message&&!modal.open)toast(message);
  return true;
}

// 多选复制由调用方显示已复制条数，传入 null 关闭单条提示。
function copyContent(parts,message){
  if(parts.some(part=>part.path))return photos.copy(parts,message!==null);
  return copyText(parts.map(part=>part.text).join(''),message);
}

const entryParts=item=>contentParts(item.text,entryImages(item));

// 清单和多选使用相同格式。每条单独解析，避免未闭合的代码块影响下一条图片。
function combinedParts(items,lead){
  if(!lead&&items.length===1)return entryParts(items[0]);
  const parts=lead?[...entryParts(lead),{text:'\n\n'}]:[];
  items.forEach((item,i)=>{
    parts.push({text:i?'\n---\n':'---\n'});
    for(const part of entryParts(item))parts.push(part);
  });
  if(items.length)parts.push({text:'\n---'});
  return parts;
}

// 图片复制可能耗时。等桌面端确认成功，并确认用户仍在处理同一批待办。
async function copyAndStart(parts,items,active){
  const unchanged=desktopApp.trackRevision();
  if(!await copyContent(parts,null))return;
  if(!unchanged()||!active()){
    toast('已复制，记录未变更');
    return;
  }
  selected=null;
  changeStates(items,'done','已复制并开始处理'+(items.length>1?' '+items.length+' 条':''));
}

function copyEntry(item,start=false){
  const parts=entryParts(item);
  if(!start||item.state!=='open')return copyContent(parts,isPromptView()?'已复制正文':undefined);
  const owner=current(),sourceView=view;
  return copyAndStart(parts,[item],()=>!selected&&view===sourceView&&current()===owner&&owner.items.includes(item));
}
