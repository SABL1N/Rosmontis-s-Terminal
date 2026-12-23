'use strict';

// 以密文记录对象为键。编辑和切换保护方式会生成新对象，旧缓存随原对象释放。
const vaultLabels=(()=>{
  let cache=new WeakMap(),used=false,releaseTimer=0;
  let queue,loading=false;
  const batchSize=32;
  const pending={title:'读取中…',pending:true};
  const unreadable={title:'无法解密的账密',locked:true};
  const unavailableGroup={title:'无法解密的分类',locked:true};
  const info=item=>cache.get(item)||pending;
  function remember(item,{title,account,url,hideAccount,hasPassword}){
    const hasAccount=!!(account||hideAccount);
    used=true;
    cache.set(item,{title,account:hideAccount?'':account,url,hideAccount,hasAccount,hasPassword});
  }

  // 搜索覆盖已折叠分类。其余时候只读取当前页面展开的条目。
  function* needed(){
    if(view==='trash'){
      for(const record of db.trash)if(record.kind==='credential')yield record.value;
    }else if(view==='vault'){
      yield* db.credentialGroups;
      // 搜索前必须先加载全部摘要。普通浏览则按界面分组顺序优先加载首屏。
      if(listing.query)yield* db.credentials;
      else{
        const folded=new Set(db.foldedCredentialGroups);
        for(const group of listing.groups)if(!folded.has(group.key))yield* group.rows;
      }
    }
  }

  function clear(){
    clearTimeout(releaseTimer);
    releaseTimer=0;
    used=false;
    cache=new WeakMap();
    queue=null;
  }
  // 同时只读一批。关闭页面时停止排队，短时间返回可以复用已读取的摘要。
  function prepare(){
    if(view!=='vault'&&view!=='trash'){
      queue=null;
      if((used||loading)&&!releaseTimer)releaseTimer=setTimeout(clear,60000);
      return;
    }
    clearTimeout(releaseTimer);
    releaseTimer=0;
    queue=needed();
    if(!loading)load();
  }
  async function load(){
    let refreshed;
    loading=true;
    try{
      while(queue){
        const batch=[];
        while(batch.length<batchSize){
          const {value,done}=queue.next();
          if(done)break;
          if(!cache.has(value))batch.push(value);
        }
        if(!batch.length)break;
        const owner=cache;
        let labels;
        try{labels=await desktopApp.describeVault(batch.map(t=>t.box))}
        catch{labels=[]}
        // 切换数据文件或缓存过期后，迟到的结果不得写入新缓存。
        if(owner!==cache)continue;
        used=true;
        batch.forEach((item,i)=>{
          if(typeof labels?.[i]?.title==='string')remember(item,labels[i]);
          else cache.set(item,item.box.startsWith('group1:')?unavailableGroup:unreadable);
        });
        if(!queue)continue;
        refreshed=listing;
        if(view==='vault'&&!listing.query)listRenderer.refreshVaultRows(batch);
      }
    }finally{
      loading=false;
      queue=null;
    }
    if(!refreshed||refreshed!==listing)return;
    if(view==='vault'&&!listing.query)listRenderer.updateVaultHeights();
    else renderList();
  }
  return {info,remember,prepare,clear};
})();
