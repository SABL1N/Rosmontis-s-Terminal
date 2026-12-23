"""隔离验证文档窗口复用的编辑内核。全部用虚拟图片和合成文本。"""
from playwright.sync_api import expect
from 桌面模拟 import SOURCE, setup, run_pages
from 图片插入 import open_photo


def check(page, file):
    errors=setup(page,file,count=0)
    run=page.evaluate
    page.add_script_tag(path=SOURCE/'文档语法.js')
    page.add_style_tag(path=SOURCE/'文档语法.css')
    page.route('https://memo-image.invalid/**',lambda r:r.fulfill(
        content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="88" height="46"/>'))
    run(r"""()=>{
      mock.readPaths=[];
      desktopApp.imageStamp=async path=>{mock.readPaths.push(path);return 1};
      desktopApp.imageFolder=async path=>mock.folder=path;
      desktopApp.copyImages=async parts=>mock.payload=parts;
      mock.show=doc=>{
        mock.doc?.destroy();
        mock.changes=0;
        mock.doc=createMarkdownEditor(document.querySelector('#documentDraft'),doc,{
          label:'测试文档',hint:'空白',filePath:'D:\\测试 目录\\资料\\说明.md',onChange(){mock.changes++}
        });
      };
      go('draft'); draftEditor.destroy();
    }""")
    body=page.locator('#documentDraft .cm-content')
    doc=('# **测试** 文档 [链接](https://example.org) ##\n\n'
         '二级标题\n---\n\n## 模块 \x60run\x60\n\n'
         '\x60\x60\x60py\n# 这一行不在大纲中\nprint("x")\nif True: return 42\n\x60\x60\x60\n\n'
         '![示意](./插图/图%20片.png)\n\n'
         '![标注](<../其它 文件.jpg> "标题")\n\n'
         '![引用][link]\n\n[link]: ./共享.png\n\n'
         '![备用](图片 有空格.png)\n\n'
         '\x60![示例](./示例.png)\x60\n\n'
         '![远程](https://example.org/img.png)\n\n![共享](//server/shared/img.png)\n')
    run('text=>mock.show(text)',doc)
    assert run('mock.doc.state.doc.toString()')==doc and run('mock.changes===0')
    assert run('markdownOutline(mock.doc)')==[
        {'level':1,'text':'测试 文档 链接','from':0},
        {'level':2,'text':'二级标题','from':doc.index('二级标题')},
        {'level':2,'text':'模块 run','from':doc.index('## 模块')}]
    assert run('!markdownPlain(mock.doc)')
    assert body.locator('.syntax-keyword').all_text_contents()==['if','return']
    assert body.locator('.syntax-string').all_text_contents()==['"x"']
    assert body.locator('.syntax-value').all_text_contents()==['True','42']
    expect(body.locator('.syntax-comment')).to_have_text('# 这一行不在大纲中')
    img=body.locator('.md-photo img')
    expect(img).to_have_count(4)
    paths=['D:/测试 目录/资料/插图/图 片.png','D:/测试 目录/其它 文件.jpg',
           'D:/测试 目录/资料/共享.png','D:/测试 目录/资料/图片 有空格.png']
    assert run('imageReferences(mock.doc.state.doc.toString(),mock.doc).map(t=>t.path)')==paths
    expect(img.first).to_be_visible()
    open_photo(page,img.first)
    page.click('#photoCopy')
    assert run('mock.payload[0].path')==paths[0]
    page.click('#photoFolder')
    assert run('mock.folder')==paths[0]
    page.click('#photoClose')
    assert set(run('mock.readPaths'))<=set(paths)

    # 另存后原文、选区与撤销记录保持不变，但展示、查看大图均依据新目录。
    run("""()=>{
      mock.doc.dispatch({changes:{from:2,insert:'编辑'},selection:{anchor:4}});
      renameMarkdownFile(mock.doc,'E:/新目录/笔记.md');
    }""")
    assert run('mock.changes===1 && mock.doc.state.selection.main.head===4')
    open_photo(page,img.first)
    page.click('#photoFolder')
    assert run('mock.folder')=='E:/新目录/插图/图 片.png'
    page.click('#photoClose')
    run('mock.doc.focus()')
    page.keyboard.press('Control+z')
    assert run('mock.doc.state.doc.toString()')==doc
    assert run('imageReferences(mock.doc.state.doc.toString(),mock.doc)[0].path')=='E:/新目录/插图/图 片.png'
    assert run(r"""()=>{
      const paths=['https://other/x.jpg','//server/image.jpg','//?/D:/foo.png','data:image/png;base64,a',
        'file://server/a.png','%2f%2fserver/x.png','..\\..\\outside.jpg','../bad.png:stream'];
      return paths.every(p=>!photos.localPath(p,'D:/example/doc.md')) && !photos.localPath('image.jpg');
    }""")

    # 大文档简化时原始 Markdown 仍可定位、修改、保存、撤销。
    run(r"""()=>{
      mock.long='# 标题\n\n**正文**\n\n'.repeat(20000);
      mock.show(mock.long);
      showWordCount($('#draftWords'),mock.long,mock.doc);
      mock.doc.dispatch({changes:{from:mock.long.length,insert:'末尾'}});
      mock.doc.focus();
    }""")
    assert run("markdownPlain(mock.doc)&&!markdownOutline(mock.doc).length&&mock.doc.state.doc.toString()===mock.long+'末尾'")
    page.keyboard.press('Control+z')
    assert run('mock.doc.state.doc.toString()===mock.long')
    run('mock.doc.destroy()')
    assert not errors,errors
    print('PASS 文档标题、代码着色、相对路径、另存重定位、图片大图及复制、长文简化和撤销')


if __name__=='__main__':
    run_pages(check,'文档语法')
