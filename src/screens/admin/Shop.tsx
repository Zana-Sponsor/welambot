import { useState } from 'react'
import { useSettings } from '../../app/settings'
import { Tabs } from '../../components/ui'
import type { Lang } from '../../i18n'
import { admin, type ShopOrder, type ShopStatus } from './api'
import { ListState, LoadMore, Panel, personName, SectionHeader, StatusPill, usePaged, When, type Tone } from './kit'
import { useAdminText } from './text'

/*
 * Buyers' orders from every page's order form in Messenger, newest first, to help a customer who asks (read
 * only: each order is its page owner's to change). A row opens to the buyer's details.
 */

type Filter = 'placed' | ShopStatus

const FILTERS: readonly Filter[] = ['placed', 'received', 'approved', 'shipped', 'delivered', 'rejected', 'cancelled', 'incomplete']

const WORDS: Record<
  Lang,
  {
    intro: string
    filters: Record<Filter, string>
    empty: string
    emptyBody: string
    buyer: string
    page: string
    owner: string
    phone: string
    city: string
    address: string
    product: string
    price: string
    code: string
    model: string
    size: string
    age: string
    color: string
    flavor: string
    weight: string
    quantity: string
    date: string
    message: string
    notes: string
    language: string
    lang: Record<'ckb' | 'ar', string>
    step: string
  }
> = {
  ckb: {
    intro: 'داواکارییەکانی کڕیاران لە فۆڕمی داواکاری پەیجەکان لە ماسنجەر. تەنها بۆ بینین و یارمەتیدانی خاوەن پەیج؛ گۆڕینی دۆخ کاری خاوەن پەیجە.',
    filters: { placed: 'هەموو', received: 'وەرگیراوە', approved: 'پەسەندکرا', shipped: 'نێردرا', delivered: 'گەیەندرا', rejected: 'ڕەتکرایەوە', cancelled: 'هەڵوەشێنرایەوە', incomplete: 'ناتەواو' },
    empty: 'هیچ داواکارییەک نییە.',
    emptyBody: 'داواکارییە نوێیەکان لێرە ڕیز دەکرێن.',
    buyer: 'کڕیار',
    page: 'پەیج',
    owner: 'خاوەن',
    phone: 'مۆبایل',
    city: 'شار',
    address: 'ناونیشان',
    product: 'بەرهەم',
    price: 'نرخ',
    code: 'کۆدی داواکاری',
    model: 'مۆدێل',
    size: 'قەبارە',
    age: 'تەمەن',
    color: 'ڕەنگ',
    flavor: 'تام',
    weight: 'کێش',
    quantity: 'دانە',
    date: 'کاتی گەیاندن',
    message: 'نووسین',
    notes: 'تێبینی',
    language: 'زمانی کڕیار',
    lang: { ckb: 'کوردی', ar: 'عەرەبی' },
    step: 'هەنگاوی ماوە',
  },
  ar: {
    intro: 'طلبات الزبائن من استمارات الطلب في ماسنجر لكل الصفحات. للاطلاع ومساعدة صاحب الصفحة فقط؛ تغيير الحالة لصاحب الصفحة.',
    filters: { placed: 'الكل', received: 'مستلم', approved: 'مقبول', shipped: 'تم الشحن', delivered: 'تم التوصيل', rejected: 'مرفوض', cancelled: 'ملغى', incomplete: 'غير مكتمل' },
    empty: 'لا توجد طلبات.',
    emptyBody: 'ستُدرج الطلبات الجديدة هنا.',
    buyer: 'الزبون',
    page: 'الصفحة',
    owner: 'المالك',
    phone: 'الموبايل',
    city: 'المدينة',
    address: 'العنوان',
    product: 'المنتج',
    price: 'السعر',
    code: 'رمز الطلب',
    model: 'الموديل',
    size: 'القياس',
    age: 'العمر',
    color: 'اللون',
    flavor: 'النكهة',
    weight: 'الوزن',
    quantity: 'العدد',
    date: 'موعد التوصيل',
    message: 'النص',
    notes: 'ملاحظة',
    language: 'لغة الزبون',
    lang: { ckb: 'الكردية', ar: 'العربية' },
    step: 'الخطوة المتبقية',
  },
  en: {
    intro: 'Buyers’ orders from every page’s order form in Messenger. To look and help a page’s owner only; changing an order is its owner’s.',
    filters: { placed: 'All', received: 'Received', approved: 'Approved', shipped: 'Shipped', delivered: 'Delivered', rejected: 'Rejected', cancelled: 'Cancelled', incomplete: 'Incomplete' },
    empty: 'No orders.',
    emptyBody: 'New orders will be listed here.',
    buyer: 'Buyer',
    page: 'Page',
    owner: 'Owner',
    phone: 'Mobile',
    city: 'City',
    address: 'Address',
    product: 'Product',
    price: 'Price',
    code: 'Order code',
    model: 'Model',
    size: 'Size',
    age: 'Age',
    color: 'Colour',
    flavor: 'Flavour',
    weight: 'Weight',
    quantity: 'Quantity',
    date: 'Delivery time',
    message: 'Message',
    notes: 'Note',
    language: 'Buyer’s language',
    lang: { ckb: 'Kurdish', ar: 'Arabic' },
    step: 'Step left',
  },
}

const TONE: Record<ShopStatus, Tone> = { received: 'warn', approved: 'good', shipped: 'good', delivered: 'neutral', rejected: 'bad', cancelled: 'neutral', incomplete: 'neutral' }

const phoneShown = (phone: string) => (/^07\d{9}$/.test(phone) ? `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}` : phone)

export function ShopSection() {
  const a = useAdminText()
  const { lang } = useSettings()
  const w = WORDS[lang]
  const [filter, setFilter] = useState<Filter>('placed')
  const [counts, setCounts] = useState<Partial<Record<ShopStatus, number>>>({})
  const [pages, setPages] = useState<Record<string, { name: string; ownerId: string }>>({})
  const list = usePaged(async (before) => {
    const page = await admin.shopOrders({ status: filter, before, limit: 50 })
    setCounts(page.counts)
    setPages((known) => ({ ...known, ...page.pages }))
    return { items: page.orders, next: page.next, people: page.people }
  }, filter)
  const count = (name: Filter) => (name === 'placed' ? Object.entries(counts).reduce((sum, [status, n]) => sum + (status === 'incomplete' ? 0 : (n ?? 0)), 0) : (counts[name] ?? 0))
  return (
    <>
      <SectionHeader title={a.sections.shop} intro={w.intro} />
      {/* Eight lists: they scroll sideways in their own row rather than widen the page. */}
      <Tabs
        label={a.sections.shop}
        value={filter}
        onChange={setFilter}
        qa="admin-shop-tabs"
        listClassName="max-w-full"
        options={FILTERS.map((value) => ({ value, label: `${w.filters[value]} (${count(value)})` }))}
      >
        <Panel qa="admin-shop" className="mt-4 overflow-hidden">
          <ListState loading={list.state === 'loading'} error={list.state === 'failed' ? list.error : null} empty={list.items.length === 0} emptyText={w.empty} emptyBody={w.emptyBody} onRetry={list.reload}>
            <ul className="divide-y divide-line">
              {list.items.map((order: ShopOrder) => {
                const page = pages[order.pageId]
                return (
                  <li key={order.id} data-qa="admin-shop-row">
                    <details className="group">
                      <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors duration-100 hover:bg-subtle [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <span className="block text-label text-fg">
                            <bdi>{order.buyerName || w.buyer}</bdi>
                            {' · '}
                            <bdi>{order.product}</bdi>
                          </span>
                          <span className="mt-0.5 flex flex-wrap gap-x-2 text-caption text-fg-3">
                            <span dir="ltr" data-qa="admin-shop-code" className="tabular-nums">
                              #{order.code}
                            </span>
                            <span>
                              · <bdi>{page?.name ?? order.pageId}</bdi>
                            </span>
                            {order.city && (
                              <span>
                                · <bdi>{order.city}</bdi>
                              </span>
                            )}
                            <span>
                              · <When iso={order.placedAt ?? order.createdAt} />
                            </span>
                          </span>
                        </span>
                        <StatusPill tone={TONE[order.status]}>{w.filters[order.status]}</StatusPill>
                      </summary>
                      <dl className="grid gap-x-6 gap-y-2 border-t border-line bg-subtle px-4 py-3 text-label sm:grid-cols-2">
                        {[
                          [w.code, order.code],
                          [w.page, page?.name ?? order.pageId],
                          [w.owner, page ? personName(list.people, page.ownerId, a) : null],
                          [w.phone, order.phone ? phoneShown(order.phone) : null],
                          [w.city, order.city],
                          [w.address, order.address],
                          [w.price, order.price || null],
                          [w.model, order.model],
                          [w.size, order.size],
                          [w.age, order.age],
                          [w.color, order.color],
                          [w.flavor, order.flavor],
                          [w.weight, order.weight],
                          [w.quantity, order.quantity ? String(order.quantity) : null],
                          [w.date, order.date],
                          [w.message, order.message],
                          [w.notes, order.notes],
                          [w.language, w.lang[order.lang]],
                          [w.step, order.step],
                        ]
                          .filter((entry): entry is [string, string] => Boolean(entry[1]))
                          .map(([label, value]) => (
                            <div key={label} className="flex min-w-0 gap-2">
                              <dt className="shrink-0 text-fg-3">{label}:</dt>
                              <dd dir="auto" className="min-w-0 text-start text-fg [overflow-wrap:anywhere]">
                                {value}
                              </dd>
                            </div>
                          ))}
                      </dl>
                    </details>
                  </li>
                )
              })}
            </ul>
            {list.next && (
              <div className="px-4 pb-4">
                <LoadMore next={list.next} busy={list.state === 'more'} onMore={list.more} />
              </div>
            )}
          </ListState>
        </Panel>
      </Tabs>
    </>
  )
}
