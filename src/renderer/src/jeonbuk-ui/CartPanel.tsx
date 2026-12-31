import { useEffect, useState } from 'react'
import { Hand, ShoppingCart, Bot } from 'lucide-react'
import type { ShopState, SchoolRow, SchoolRequest } from '#shared/jeonbuk-folders'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { school, messageOf } from './use-school-folders'

function won(n: number | null) {
  return n === null ? '미확인' : `${n.toLocaleString('ko-KR')}원`
}
export function CartPanel({ row }: { row?: SchoolRow }) {
  const [shop, setShop] = useState<ShopState>()
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState(false)
  const id = row?.id
  useEffect(() => {
    let live = true
    const read = async () => {
      try {
        const result = await school({ action: 'shopStatus', id })
        if (live) {
          setShop(result.shop)
        }
      } catch (error) {
        if (live) {
          setNotice(messageOf(error))
        }
      }
    }
    void read()
    const timer = window.setInterval(() => void read(), 650)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [id])
  async function send(request: SchoolRequest) {
    try {
      const result = await school(request)
      setShop(result.shop)
      setNotice('')
    } catch (error) {
      setNotice(messageOf(error))
    }
  }
  const teacher = shop?.mode === 'teacher'
  const bot = shop?.mode === 'bot'
  const question = shop?.question
  function manual() {
    if (teacher) {
      void send({ action: 'shopClose' })
      return
    }
    const rect = document.querySelector('.jb-main')?.getBoundingClientRect()
    const header = document.querySelector('.jb-top')?.getBoundingClientRect()
    if (!id || !rect || !header) {
      return
    }
    const top = Math.max(30, Math.ceil(header.bottom))
    void send({
      action: 'shopOpen',
      id,
      box: {
        x: Math.ceil(rect.x),
        y: top,
        width: Math.floor(rect.width) - 1,
        height: Math.floor(rect.bottom) - top - 1
      }
    })
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-2 border-t bg-background px-3 py-1 text-xs">
      <div role="status" className="flex items-center gap-2 font-medium">
        {teacher ? (
          <Hand className="size-4" />
        ) : bot ? (
          <Bot className="size-4" />
        ) : (
          <ShoppingCart className="size-4" />
        )}
        {teacher ? '선생님이 직접 보는 중' : bot ? '봇이 움직이는 중' : '가상 학용품점 · 대기 중'}{' '}
        {shop?.name}
      </div>
      {shop && (
        <div className="flex flex-wrap gap-1">
          {teacher && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void send({ action: 'shopReturn', id })}
            >
              장바구니로 돌아가기
            </Button>
          )}
          {!teacher && (
            <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
              상품 비교와 장바구니
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={bot || (!teacher && row?.role !== 'folder')}
            onClick={manual}
          >
            {teacher ? '직접 보기 끝내기' : '직접 보기'}
          </Button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {!teacher && !open && shop?.cart?.notice && (
        <p role="alert" className="w-full break-words">
          {shop.cart.notice}
        </p>
      )}
      {shop && (
        <Dialog open={open && !question} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>상품 비교와 장바구니</DialogTitle>
              <DialogDescription>
                가상 학용품점입니다. 주문과 결제는 선생님이 직접 합니다.
              </DialogDescription>
            </DialogHeader>
            <div className="grid max-h-[62vh] gap-3 overflow-auto text-sm">
              <h3 className="font-semibold">검색 결과</h3>
              {shop.matches.length ? (
                <table className="text-left">
                  <thead>
                    <tr>
                      <th>상품</th>
                      <th>규격</th>
                      <th>단가</th>
                      <th>배송비</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shop.matches.map((m) => (
                      <tr className="border-t" key={m.id}>
                        <td className="py-2">
                          {m.name} {!m.available && '품절'}
                        </td>
                        <td>{m.specs.join(' · ')}</td>
                        <td>{won(m.price)}</td>
                        <td>{won(m.fee)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p>폴더봇에게 필요한 물건을 찾아 달라고 해 주세요.</p>
              )}
              <h3 className="font-semibold">장바구니</h3>
              {shop.cart?.items.map((i) => (
                <div className="border-t pt-2" key={i.id + i.spec}>
                  {i.name} · {i.spec} · {i.qty ?? '미확인'}개 · 단가 {won(i.price)} · 배송비{' '}
                  {won(i.fee)} · 합계 {won(i.total)}
                </div>
              ))}
              {!!shop.cart?.items.length && (
                <p className="font-medium">전체 합계 {won(shop.cart.amount)}</p>
              )}
              {shop.cart?.notice && <p>{shop.cart.notice}</p>}
              {shop.file && <p>저장한 표 · {shop.file}</p>}
            </div>
          </DialogContent>
        </Dialog>
      )}
      {question && (
        <Dialog open>
          <DialogContent size="form">
            <DialogHeader>
              <DialogTitle>수량을 확인해 주세요</DialogTitle>
              <DialogDescription>
                {question.folder}에서 {question.name} {question.spec} {question.qty}개를 더 담으면
                30개가 넘습니다. 담을까요?
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2">
              {[false, true].map((yes) => (
                <Button
                  key={String(yes)}
                  variant={yes ? 'default' : 'outline'}
                  onClick={() =>
                    void send({ action: 'shopAnswer', id, question: question.id, yes })
                  }
                >
                  {yes ? '담기' : '취소'}
                </Button>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
