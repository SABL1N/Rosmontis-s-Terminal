'use strict';

// 备忘录与 Markdown 共用主题和时段，文档无需初始化备忘录的场景、设置或数据。
const themeColors=(()=>{
  const names={forest:'松林绿',lake:'湖水蓝',apricot:'暖杏色',lilac:'淡紫色',midnight:'夜空蓝',graphite:'石墨灰'};
  const valid=id=>typeof id==='string'&&Object.hasOwn(names,id);
  const periods=[
    {start:5,id:'dawn',label:'黎明'},
    {start:7,id:'morning',label:'清晨'},
    {start:11,id:'noon',label:'正午'},
    {start:14,id:'afternoon',label:'午后'},
    {start:17,id:'sunset',label:'日落'},
    {start:19,id:'evening',label:'入夜'},
    {start:21,id:'night',label:'深夜'}
  ];
  function periodAt(hour){
    for(let i=periods.length-1;i>=0;i--)if(hour>=periods[i].start)return periods[i];
    return periods[periods.length-1];
  }
  function apply(id,period){
    const root=document.documentElement;
    const dynamic=id==='dynamic';
    if(!dynamic&&!valid(id))id='forest';
    const changed=root.dataset.theme!==id;
    if(!changed&&(!dynamic||root.dataset.period===period.id))return false;
    root.dataset.theme=id;
    if(dynamic)root.dataset.period=period.id;
    else delete root.dataset.period;
    return true;
  }
  function values(...names){
    const style=getComputedStyle(document.documentElement);
    return names.map(key=>style.getPropertyValue('--'+key).trim());
  }
  return {names,valid,periodAt,apply,values};
})();
