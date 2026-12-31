// Executed only in the isolated document, with counts crossing back to the app.
export const measureLessonSource = String.raw`(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms))
  const pages = []
  const seen = new Set()
  const controls = 'button,[role="button"],.opt,.choice,.tile,.cell,.option,label'
  const spills = (rect, box, size) => {
    const middle = (rect.top + rect.bottom) / 2
    const half = size * .37
    return middle - half < box.top + 1 || middle + half > box.bottom - 1 ||
      rect.left < box.left - 1 || rect.right > box.right + 1
  }
  const print = Array.from(document.querySelectorAll('style')).some(style => /@page|@media\s+print/i.test(style.textContent))
  await Promise.race([document.fonts.ready,wait(120)])
  for (let index = 1; index <= 20; index++) {
    await wait(index===1 ? 35 : 64)
    const signature = document.body.innerText.slice(0,4096)
    if (seen.has(signature)) break
    seen.add(signature)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const rects = []
    let outside = false, overlap = false, small = false, button = false
    for(let node; (node=walker.nextNode()) && rects.length<420;) {
      const el = node.parentElement
      if (!el || !node.textContent.trim() || el.closest('style,script,template,svg,[hidden]') ||
          !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue
      const style = getComputedStyle(el)
      const range = new Range()
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.height < 3) continue
        if (r.left < -3 || r.right > innerWidth+3 || (!print && (r.top < -3 || r.bottom > innerHeight+3))) outside = true
        const secondary = el.closest('small,nav,footer,button,sup,sub')
        const min = print ? 12 : secondary ? 14 : 21
        if (parseFloat(style.fontSize)<min && node.textContent.trim().length>2) small = true
        const size = parseFloat(style.fontSize)
        const leading = Math.max(0,(r.height-size*.74)/2)
        let depth=0
        for(let box=el; box && box!==document.body && depth++<9; box=box.parentElement) {
          const css = getComputedStyle(box)
          if (css.display.startsWith('inline') || css.display==='contents') continue
          const b = box.getBoundingClientRect()
          if (b.height<=2 || b.width<=2) continue
          if (box.matches(controls) && spills(r,b,size)) button = true
          if (r.left<b.left-5 || r.right>b.right+5 ||
              ((r.top+leading<b.top-5 || r.bottom-leading>b.bottom+5) && !(print && css.overflowY==='auto'))) outside = true
        }
        if (rects.some(old=>Math.min(r.right,old.right)-Math.max(r.left,old.left)>5 &&
          Math.min(r.bottom,old.bottom)-Math.max(r.top,old.top)>Math.min(r.height,old.height)*.35)) overlap = true
        rects.push(r)
      }
    }
    pages.push({index,outside,overlap,small,button})
    if (print) break
    document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',code:'ArrowRight',bubbles:true,cancelable:true}))
  }
  if (!print && pages.length===1 && !pages[0].button) {
    const until = performance.now()+650
    for (let step=0; step<10 && performance.now()<until; step++) {
      const visible = Array.from(document.querySelectorAll(controls)).slice(0,120)
        .filter(el=>el.offsetWidth && !el.disabled && !el.closest('a,form,[hidden]') &&
          el.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
          !/처음|다시|섞기|새 판|전체|인쇄|소리|닫기/.test(el.textContent))
      if (!visible.length) break
      const choices = visible.filter(el=>el.matches('.opt,.choice,.option'))
      const next = visible.find(el=>/^(다음|계속|확인)/.test(el.innerText.trim()))
      const targets = choices.length ? choices : next ? [next] : visible
      targets[step%targets.length].click()
      await wait(50)
      for (const el of Array.from(document.querySelectorAll(controls)).slice(0,120)) {
        if (!el.offsetWidth || !el.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue
        const box = el.getBoundingClientRect()
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        const range = new Range()
        for (let n; (n=walker.nextNode()) && performance.now()<until;) {
          if (!n.textContent.trim()) continue
          range.selectNodeContents(n)
          const size = parseFloat(getComputedStyle(n.parentElement).fontSize)
          for (const r of range.getClientRects()) {
            if (r.width>1 && r.height>2 && spills(r,box,size)) pages[0].button = true
          }
        }
        if (pages[0].button) break
      }
      if (pages[0].button) break
    }
  }
  return {width:innerWidth,height:innerHeight,pages}
})()`
