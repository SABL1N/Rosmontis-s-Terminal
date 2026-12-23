"""统计离线列表的同步渲染、内存和消息数量，不把模拟数据当成桌面端实际耗时。"""
import json
from statistics import median
from 桌面模拟 import run_pages,setup


def measure(page, file):
    errors = setup(page, file)
    session = page.context.new_cdp_session(page)
    results = {}
    def snapshot(key):
        session.send('HeapProfiler.collectGarbage')
        results[key+'_heap_MiB'] = round(session.send('Runtime.getHeapUsage')['usedSize']/1048576, 2)
        # 堆取样之后再统计节点，排除 Playwright 构造选择器结果的临时分配。
        results[key+'_elements'] = page.evaluate("list.getElementsByTagName('*').length")

    def samples(key, action):
        # 等布局完成，统计同步脚本与样式布局，不把等待下一帧的时间算进去。
        elapsed = page.evaluate("""async () => {
          const times=[];
          for (let i=0;i<9;i++){
            await new Promise(requestAnimationFrame);
            const start=performance.now();
            """ + action + """
            void main.offsetHeight;
            times.push(performance.now()-start);
          }
          return times;
        }""")
        results[key+'_ms'] = round(median(elapsed[1:]), 2)

    # 给首屏可见块和滚动缓冲区相同的挂载时间。
    page.wait_for_timeout(130)
    snapshot('tasks')
    samples('task_render','renderList();')
    samples('task_search',"""$search.value=i%2?'检索':'其他';setScope(false);""")
    page.evaluate("""()=>{
        exitSearch();mock.start=null;
        mock.slow=5;
        const watch=new MutationObserver(()=>{
          if(!list.querySelector('.credTitle'))return;
          watch.disconnect();
          mock.first=performance.now()-mock.timer;
          mock.firstRead=mock.reads;
        });
        watch.observe(list,{subtree:true,childList:true});
        mock.timer=performance.now();go('vault');
    }""")
    page.wait_for_function('() => mock.reads===1000 && !mock.pending && document.querySelector(".credTitle")')
    results['vault_first_ms'] = round(page.evaluate('mock.first'),2)
    results['vault_first_read'] = page.evaluate('mock.firstRead')
    page.wait_for_timeout(130)
    results['peak_requests'] = page.evaluate('mock.peak')
    results['bridge_requests'] = page.evaluate('mock.batches')
    snapshot('vault')
    samples('vault_render','renderList();')
    samples('vault_search',"""$search.value=i%2?'站点':'站';setScope(false);""")
    page.evaluate('exitSearch(); main.scrollTop=main.scrollHeight')
    page.locator('.credential[data-id="c999"]').wait_for()
    assert page.locator('.credential[data-id="c999"] .credTitle').inner_text() == '站点999'
    assert page.evaluate('mock.reads===1000 && !mock.writes')
    page.evaluate("go('pool')")
    page.wait_for_timeout(130)
    snapshot('return')
    # 实际执行展开、折叠及单条修改的撤销和重做。同步耗时包含渲染与保存序列化。
    samples('fold_roundtrip',"""for(let n=0;n<2;n++)list.querySelector('.taskGroup .fold').click();""")
    page.evaluate("""()=>{mock.original=current().items[0].text;
        updateItem(current().items[0],{text:'修改测试'},'已保存修改');
    }""")
    samples('undo_redo','undoHistory.undo();undoHistory.redo();')
    assert page.evaluate("current().items[0].text==='修改测试'")
    page.evaluate("undoHistory.undo()")
    assert page.evaluate("current().items[0].text===mock.original")
    # 6 个项目，每项目 3000 条，混合中英文长文本。只改变查询条件。
    page.evaluate("""()=>{
      for(let p=1;p<=5;p++){
        const other=project('测试'+p);
        other.items=current().items.map(t=>({...t,id:p+'-'+t.id,text:'Alpha 流程与性能评估 '.repeat(18)+t.text}));
        db.projects.push(other);
      }
    }""")
    samples('many_search',"""$search.value=i%2?'检索':'其他';setScope(false);""")
    assert page.evaluate("listing.total===9000&&listing.count===900")
    page.evaluate('exitSearch()')
    assert not errors, errors
    print(json.dumps(results), flush=True)


if __name__ == '__main__':
    run_pages(measure, '性能测试')
