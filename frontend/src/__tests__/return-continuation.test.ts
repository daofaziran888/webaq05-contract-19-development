// @ts-nocheck
import { describe, it, expect, beforeEach } from 'vitest'
import {
  acknowledge,
  continueFromReturn,
  continuationFor,
  continuationLedger,
  issue,
  loadDocket,
  locateReturnedEdit,
  makeReturnedEdit,
  openReturnedEdit,
  register,
  reviewContinuation,
  samplePacket,
  saveReturnedEdit,
  updateDocket,
  verifyReturnedEdit,
} from '@/domain/material-circulation'

const R2 = {
  documentId: 'HT-041',
  revision: 'R2',
  counterparty: '北岭设备合作方',
  sections: [
    { id: 'place-note', text: '交付地点改为北岭二号仓，仅内部掌握', format: '正文', scope: '仅供经办' },
    { id: 'date', text: '交付日期 12 月 20 日', format: '重点', scope: '对方可阅' },
    { id: 'delivery', text: '验收件周五 16 时交接', format: '重点', scope: '对方可阅' },
  ],
}

let storage: Storage

function makeStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage
}

const DATE_R1 = '2026-12-01T09:00:00.000Z'
const DATE_R2 = '2026-12-05T09:00:00.000Z'
const DATE_NEW = '2026-12-10T09:00:00.000Z'

/** 办好 R1、R2 两份签发件，再从 R1 的实发副本得到收件人回传。 */
async function seed() {
  storage = makeStorage()
  updateDocket(storage, data => {
    register(data, samplePacket)
    issue(data, 'HT-041/R1', DATE_R1)
    acknowledge(data, 'HT-041/R1', DATE_R1)
    register(data, R2)
    issue(data, 'HT-041/R2', DATE_R2)
    acknowledge(data, 'HT-041/R2', DATE_R2)
  })
  const docket = loadDocket(storage)
  const r1 = docket.deliveries.find(item => item.copy.reference === 'HT-041/R1')!
  return { docket, r1, edit: await makeReturnedEdit(r1.copy, 'delivery', '验收件改到北岭一号仓，周五 16 时交接') }
}

describe('按回传来件检索原件', () => {
  it('不先选签发件也能从来件找回原件与审阅记录', async () => {
    const { edit } = await seed()
    const located = await openReturnedEdit(loadDocket(storage), JSON.stringify(edit))
    expect(located.delivery.copy.reference).toBe('HT-041/R1')
    expect(located.review.state).toBe('已签发')
    expect(located.edit.sectionId).toBe('delivery')
  })

  it('来件与所选签发件不符时按来件自身查回', async () => {
    const { edit } = await seed()
    const docket = loadDocket(storage)
    const r2 = docket.deliveries.find(item => item.copy.reference === 'HT-041/R2')!.copy
    await expect(verifyReturnedEdit(JSON.stringify(edit), r2)).rejects.toThrow('修订回传与选中的签发件不匹配')
    const located = await openReturnedEdit(docket, JSON.stringify(edit))
    expect(located.delivery.copy.reference).toBe('HT-041/R1')
  })

  it('来件编号不在台账时给出找回原件的提示', async () => {
    const { edit } = await seed()
    const unknown = { ...edit, reference: 'HT-041/R9' }
    await expect(openReturnedEdit(loadDocket(storage), JSON.stringify(unknown))).rejects.toThrow('请先找回原签发记录')
  })
})

describe('按实际来件续办', () => {
  it('办出地点单件，只含补核地点，并保留已签新日期作为依据', async () => {
    const { edit } = await seed()
    let result
    updateDocket(storage, data => {
      result = continueFromReturn(data, edit, { kind: '地点单件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })
    expect(result.created).toBe(true)
    const docket = loadDocket(storage)
    const copy = docket.deliveries.find(item => item.copy.reference === result.reference)!.copy
    expect(copy.kind).toBe('地点单件')
    expect(copy.sections).toHaveLength(1)
    expect(copy.sections[0].text).toContain('北岭一号仓')
    expect(copy.basisReference).toBe('HT-041/R2')
    expect(copy.originalReference).toBe('HT-041/R1')
    // R2 的内部地点写法与 R1 的旧日期都不随件交阅
    expect(JSON.stringify(copy.sections)).not.toContain('仅内部掌握')
    expect(JSON.stringify(copy.sections)).not.toContain('验收件周五 16 时交接')
  })

  it('办出合件时只并入已签新件的对方可阅正文', async () => {
    const { edit } = await seed()
    let result
    updateDocket(storage, data => {
      result = continueFromReturn(data, edit, { kind: '合件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })
    const docket = loadDocket(storage)
    const copy = docket.deliveries.find(item => item.copy.reference === result.reference)!.copy
    expect(copy.kind).toBe('合件')
    expect(copy.sections.map((section: any) => section.id)).toEqual(['delivery', 'date'])
    expect(JSON.stringify(copy.sections)).not.toContain('仅内部掌握')
  })

  it('签发后再次提交同一来件不产生新出件', async () => {
    const { edit } = await seed()
    let first
    updateDocket(storage, data => {
      first = continueFromReturn(data, edit, { kind: '地点单件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })
    let second
    updateDocket(storage, data => {
      second = continueFromReturn(data, edit, { kind: '地点单件', basisReference: 'HT-041/R2', issuedAt: '2026-12-11T09:00:00.000Z' })
    })
    expect(second.created).toBe(false)
    expect(second.reference).toBe(first.reference)
    expect(loadDocket(storage).deliveries.filter(item => item.copy.reference === first.reference)).toHaveLength(1)
    expect(loadDocket(storage).deliveries).toHaveLength(3)
  })

  it('同一来件不能再办出另一种格式', async () => {
    const { edit } = await seed()
    updateDocket(storage, data => {
      continueFromReturn(data, edit, { kind: '地点单件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })
    expect(() => updateDocket(storage, data => {
      continueFromReturn(data, edit, { kind: '合件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })).toThrow('不能再办出另一种格式')
    expect(loadDocket(storage).deliveries).toHaveLength(3)
  })

  it('两位经办看到同一来件：一方办出后另一方仍看到交付未确认', async () => {
    const { edit } = await seed()
    let first
    updateDocket(storage, data => {
      first = continueFromReturn(data, edit, { kind: '地点单件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })
    const otherWindow = loadDocket(storage)
    const record = otherWindow.deliveries.find(item => item.copy.reference === first.reference)!
    expect(record.acknowledgedAt).toBeNull()
    expect(continuationFor(otherWindow, edit)?.deliveryReference).toBe(first.reference)
  })

  it('第二位经办可核回第一次结果，也可暂留待核，实际收件回执到达前不能核回', async () => {
    const { edit } = await seed()
    let first
    updateDocket(storage, data => {
      first = continueFromReturn(data, edit, { kind: '地点单件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
    })
    const before = loadDocket(storage)
    const pending = reviewContinuation(before, continuationFor(before, edit)!, '暂留', DATE_NEW, '乙')
    expect(pending.confirmation).toBe('待核')
    expect(() => updateDocket(storage, data => {
      reviewContinuation(data, continuationFor(data, edit)!, '确认', '2026-12-12T09:00:00.000Z', '乙')
    })).toThrow('收件回执')
    updateDocket(storage, data => authorize(data, first.reference))
    // 第二位经办用同一来件继续，核对回第一次的实际结果
    const after = loadDocket(storage)
    const confirmed = reviewContinuation(after, continuationFor(after, edit)!, '确认', '2026-12-12T09:00:00.000Z', '乙')
    expect(confirmed.confirmation).toBe('已核')
    expect(confirmed.reference).toBe(first.reference)
    expect(loadDocket(storage).deliveries).toHaveLength(3)
  })
})

/** 第一份实际新件的收件回执由收件人交回：这里直接把它记到第一份实件上。 */
function authorize(docket, reference: string) {
  acknowledge(docket, reference, '2026-12-11T09:00:00.000Z')
}

describe('原签发记录单查续审办理', () => {
  it('换回原来件打开 R1 能看到真正办出的实件和一笔续审', async () => {
    const { edit } = await seed()
    let first
    updateDocket(storage, data => {
      first = continueFromReturn(data, edit, { kind: '合件', basisReference: 'HT-041/R2', issuedAt: DATE_NEW })
      saveReturnedEdit(data, edit)
    })
    const docket = loadDocket(storage)
    const ledger = continuationLedger(docket, 'HT-041/R1')
    expect(ledger).toHaveLength(1)
    expect(ledger[0]).toMatchObject({ kind: '合件', reference: first.reference, basisReference: 'HT-041/R2' })
    // 续审不改动原审阅正文，也不占用后续修订版本号
    const r1 = docket.reviews.find(item => item.packet.revision === 'R1')!
    expect(r1.state).toBe('已签发')
    expect(docket.deliveries.map(item => item.copy.reference)).not.toContain('HT-041/R3')
    expect(locateReturnedEdit(docket, edit).delivery.copy.reference).toBe('HT-041/R1')
  })
})
