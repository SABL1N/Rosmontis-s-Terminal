'use strict';

// 分类名和条目共用摘要缓存，分类编辑只保存密文。
const vaultGroups=createGroupManager({
  kind:'credential',groupsKey:'credentialGroups',itemsKey:'credentials',foldKey:'foldedCredentialGroups',
  readName:group=>vaultLabels.info(group).title,commit:commitVaultChange,
  async createGroup(id,name){
    const box=await desktopApp.sealGroupName(name);
    if(!box?.startsWith('group1:')||box.length<=7)throw Error();
    const group={id,box};
    vaultLabels.remember(group,{title:name});
    return group;
  }
});
