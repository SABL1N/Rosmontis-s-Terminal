'use strict';

// 仅文档窗口引入。本地排版和代码着色都只生成 CodeMirror 的文本装饰。
const documentSyntax=(()=>{
  // 现有编辑器修改后重排整篇。大文件保留完整可编辑文本，跳过解析和逐节点排版。
  const large=doc=>doc.length>256*1024||doc.lines>6000;

  function headingText(doc,node){
    let pos=node.from,result='';
    function skip(from,to){result+=doc.sliceString(pos,from);pos=to}
    function visit(part){
      if(part.name==='Link'||part.name==='Image'){
        const [open,close]=part.getChildren('LinkMark');
        if(!close)return;
        skip(open.from,open.to);
        for(let child=open.nextSibling;child&&child.from<close.from;child=child.nextSibling)visit(child);
        skip(close.from,part.to);
      }else if(part.name==='Escape')skip(part.from,part.from+1);
      else if(part.name.endsWith('Mark'))skip(part.from,part.to);
      else for(let child=part.firstChild;child;child=child.nextSibling)visit(child);
    }
    visit(node);
    return (result+doc.sliceString(pos,node.to)).replace(/\s+/g,' ').trim();
  }
  function outline(doc,tree){
    const headings=[];
    tree.iterate({enter({name,node,from}){
      if(/^(?:ATX|Setext)Heading[1-6]$/.test(name)){
        const text=headingText(doc,node);
        if(text)headings.push({level:Number(name.at(-1)),text,from});
        return false;
      }
      if(name==='Paragraph'||name==='FencedCode'||name==='CodeBlock'||name==='Table')return false;
    }});
    return headings;
  }

  // 正文、表格和图片使用同一份引用定义。按需收集，不在排版时访问目标文件。
  function destinations(doc,tree){
    let definitions;
    const key=text=>text.trim().toLowerCase().replace(/\s+/g,' ');
    function fromReference(label){
      if(!definitions){
        definitions=new Map();
        tree.iterate({enter({name,node}){
          if(name!=='LinkReference')return;
          const id=node.getChild('LinkLabel'),url=node.getChild('URL');
          if(id&&url){
            const name=key(doc.sliceString(id.from+1,id.to-1));
            if(!definitions.has(name))definitions.set(name,doc.sliceString(url.from,url.to));
          }
          return false;
        }});
      }
      return definitions.get(key(label));
    }
    return (node,url,labelEnd)=>{
      let to=node.to,src;
      if(url)src=doc.sliceString(url.from,url.to);
      else{
        // 除 <a b.png> 和 a%20b.png 外，也兼容未转义空格的普通路径。
        if(doc.sliceString(to,to+1)==='('){
          const end=Math.min(doc.lineAt(to).to,node.nextSibling?.from??doc.length,to+4096);
          // 带空格的文件名常有副本序号，例如「截图 (1).png」。
          const match=/^\(((?:[^()<>]|\([^()<>]*\))+)\)/.exec(doc.sliceString(to,end));
          if(match&&match[1].includes(' ')){
            src=match[1];
            to+=match[0].length;
          }
        }else{
          const id=node.getChild('LinkLabel');
          const label=id&&doc.sliceString(id.from+1,id.to-1);
          src=fromReference(label||doc.sliceString(node.from+(node.name==='Image'?2:1),labelEnd.from));
        }
      }
      return {src,to};
    };
  }

  // 只读取语法树中 img 标签的本地路径和数字宽度。原标签、样式和事件均不进入 DOM。
  function tableImage(tag,filePath){
    if(!/^<img\s/i.test(tag))return null;
    let src,width,span;
    for(const attr of tag.matchAll(/\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/dg)){
      const key=attr[1].toLowerCase(),value=attr[2]??attr[3]??attr[4];
      if(key==='src')src??=value;
      if(key==='width'&&!span){
        span=attr.indices[2]||attr.indices[3]||attr.indices[4];
        if(/^[1-9]\d{0,3}(?:px)?$/i.test(value)){
          width=parseInt(value,10);
          span[1]=span[0]+String(width).length;
        }
      }
    }
    const path=src&&photos.localPath(src.trim().replaceAll('&amp;','&'),filePath);
    if(!path)return null;
    const image=new photos.Picture(path,tag,0);
    image.htmlWidth=span;
    if(width)image.width=width;
    return image;
  }

  function linkAttrs(src){
    if(!src)return null;
    const url=src.replace(/^<(.+)>$/,'$1');
    let tip;
    if(/^https?:\/\/[^\s<>]+$/i.test(url))tip='打开网页';
    else if(url.startsWith('#'))tip='跳转到标题';
    else{
      if(/^[\\/]|[<>\x00-\x1f]/.test(url)||(/^[^/\\]+:/.test(url)&&!/^(?:[a-z]:[\\/]|file:\/\/\/)/i.test(url)))return null;
      tip=/[\\/]$/.test(url)?'打开目录':/\.md(?:[?#]|$)/i.test(url)?'打开文档':'在资源管理器中查看';
    }
    return {'data-url':url,'data-tip':tip,'data-tip-keys':'source','data-tip-action':'编辑原文'};
  }

  // 轻量词法着色。未知语言按原样显示；不执行代码、不插入 HTML。
  const languages=new Map();
  function define(aliases,keywords,comment='//'){
    const spec={keywords:new Set(keywords.split(' ')),comment};
    for(const name of aliases.split(' '))languages.set(name,spec);
  }
  define('js javascript ts typescript jsx tsx mjs cjs','abstract as async await break case catch class const continue debugger default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return set static super switch this throw try typeof type var void while yield');
  define('python python3 py','and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield','#');
  define('c h cpp c++ csharp cs c# java go golang rust rs kotlin kt swift php','abstract as async await auto bool boolean break byte catch case char class const continue default defer do double else enum extends extern final finally float fn for foreach func if impl implements import in inline int interface let long match mut namespace new override package private protected public ref return short signed size_t static string struct switch template this throw throws try type typedef typename union unsigned use using var virtual void volatile where while yield');
  define('bash sh shell zsh ps1 powershell','case do done echo elif else esac exit export fi for function if in local return then while','#');
  define('sql mysql postgres postgresql sqlite','add all alter and as asc begin between by case column commit constraint count create database default delete desc distinct drop else end exists foreign from group having in index insert into is join key left like limit not on or order primary references right select set table then union unique update values view when where with','--');
  define('json jsonc yaml yml toml','', '#');
  const tokens=/\/\*[\s\S]*?(?:\*\/|$)|\/\/|--|#|"(?:[^"\\\n]|\\.)*(?:"|$)|'(?:[^'\\\n]|\\.)*(?:'|$)|\x60(?:[^\x60\\\n]|\\.)*(?:\x60|$)|\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|[a-zA-Z_$][\w$]*/gm;
  function highlight(doc,node,info,mark){
    const language=doc.sliceString(info.from,info.to).trim().split(/\s+/,1)[0].toLowerCase();
    const spec=languages.get(language);
    if(!spec)return;
    for(const code of node.getChildren('CodeText')){
      const text=doc.sliceString(code.from,code.to);
      tokens.lastIndex=0;
      let match;
      while((match=tokens.exec(text))){
        const word=match[0],first=word[0];
        let cls;
        if(word===spec.comment){
          const end=text.indexOf('\n',match.index);
          tokens.lastIndex=end<0?text.length:end;
          cls='comment';
        }else if(word.startsWith('/*'))cls='comment';
        else if(/["'\x60]/.test(first))cls=text[tokens.lastIndex]===':'?'key':'string';
        else if(/[0-9]/.test(first)||/^(?:null|nil|none|false|true|undefined)$/i.test(word))cls='value';
        else if(spec.keywords.has(word.toLowerCase()))cls='keyword';
        else if(text[tokens.lastIndex]==='(')cls='call';
        else if(text[tokens.lastIndex]===':')cls='key';
        else continue;
        mark(code.from+match.index,code.from+tokens.lastIndex,'syntax-'+cls);
      }
    }
  }
  return {large,outline,destinations,tableImage,linkAttrs,highlight};
})();
