export const formats = ['正文', '强调', '重点', '删除线'] as const
export const scopes = ['对方可阅', '仅供经办'] as const
const storageKey = 'contract-review-desk:circulation:v1'
const maxIntakeSize = 256 * 1024

export type Format = (typeof formats)[number]
export type Scope = (typeof scopes)[number]
export const copyKinds = ['地点单件', '合件'] as const
export type CopyKind = (typeof copyKinds)[number]
export type Section = { id: string; text: string; format: Format; scope: Scope }
export type Packet = {
  documentId: string
  revision: string
  counterparty: string
  sections: Section[]
}
export type Review = { packet: Packet; state: '待审阅' | '已签发' | '已退回'; reason: string }
export type Copy = {
  reference: string
  documentId: string
  revision: string
  counterparty: string
  sections: Section[]
  issuedAt: string
  /** 按回传来件续审时办出的实件类型；普通签发件没有这个字段。 */
  kind?: CopyKind
  /** 这份实件续审的原签发件编号。 */
  originalReference?: string
  /** 合并或续办时采用的新日期所依据的已签实件编号。 */
  basisReference?: string
}
export type Receipt = { reference: string; copyDigest: string; acknowledgedAt: string }
export type Delivery = { copy: Copy; acknowledgedAt: string | null; archivedAt: string | null; receipt?: Receipt }
export type ReturnedEdit = { reference: string; copyDigest: string; sectionId: string; replacement: string }
export type ReplyRecord = { edit: ReturnedEdit; nextReference: string | null }
export type Continuation = {
  /** 办理这份续审所依据的实际来件。 */
  edit: ReturnedEdit
  kind: CopyKind
  originalReference: string
  basisReference: string
  deliveryReference: string
  createdAt: string
  createdBy: string
  confirmation: '待核' | '已核'
  confirmedAt: string | null
  confirmedBy: string
}
export type ContinuationOptions = {
  kind: CopyKind
  basisReference: string
  issuedAt: string
  operator?: string
}
export type ContinuationResult = { created: boolean; reference: string; kind: CopyKind }
export type LocatedReturn = { edit: ReturnedEdit; delivery: Delivery; review: Review }
export type Dispatch = {
  id: string
  recipient: string
  references: string[]
  createdAt: string
}
export type Docket = {
  reviews: Review[]
  deliveries: Delivery[]
  replies: ReplyRecord[]
  dispatches: Dispatch[]
  continuations: Continuation[]
}

export const samplePacket: Packet = {
  documentId: 'HT-041', revision: 'R1', counterparty: '北岭设备合作方',
  sections: [
    { id: 'delivery', text: '验收件周五 16 时交接', format: '重点', scope: '对方可阅' },
    { id: 'legal-note', text: '经办律师另行确认备用验收人', format: '强调', scope: '仅供经办' },
  ],
}

function text(value: unknown, label: string, maximum: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new Error(`${label}需要填写，且最多 ${maximum} 个字符`)
  }
  return value.trim()
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}无效`)
  return value as Record<string, unknown>
}

function editionId(value: unknown, label: string): string {
  const id = text(value, label, 48)
  if (!/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/.test(id)) throw new Error(`${label}只能使用字母、数字、点、连字符和下划线`)
  return id
}

/** 签发件编号形如「合同编号/版本」，其余字符规则与版本编号一致。 */
function referenceId(value: unknown, label: string): string {
  const id = text(value, label, 48)
  const part = '[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*'
  if (!new RegExp(`^${part}/${part}$`).test(id)) throw new Error(`${label}无效`)
  return id
}

function parseDocument(input: string, label: string, maxSize = maxIntakeSize): Record<string, unknown> {
  if (new TextEncoder().encode(input).length > maxSize) throw new Error(`${label}超过 ${maxSize / 1024} KiB`)
  let value: unknown
  try {
    value = JSON.parse(input)
  } catch {
    throw new Error(`${label}需要使用 JSON 格式`)
  }
  return record(value, label)
}

export function readPacket(input: string): Packet {
  return parsePacket(parseDocument(input, '收件材料'))
}

function parsePacket(raw: Record<string, unknown>): Packet {
  if (!Array.isArray(raw.sections) || !raw.sections.length || raw.sections.length > 100) {
    throw new Error('材料需要包含 1 至 100 段内容')
  }
  const known = new Set<string>()
  const sections = raw.sections.map((value: unknown, index: number): Section => {
    const item = record(value, `第 ${index + 1} 段`)
    const id = editionId(item.id, '段落编号')
    if (known.has(id)) throw new Error(`段落编号重复：${id}`)
    known.add(id)
    const format = formats.find(candidate => candidate === item.format)
    const scope = scopes.find(candidate => candidate === item.scope)
    if (!format || !scope) throw new Error(`段落 ${id} 的格式或阅览范围无效`)
    return { id, format, scope, text: text(item.text, '段落正文', 2000) }
  })
  return {
    documentId: editionId(raw.documentId, '合同编号'),
    revision: editionId(raw.revision, '材料版本'),
    counterparty: text(raw.counterparty, '交付对象', 120),
    sections,
  }
}

export function packetKey(packet: Packet): string {
  return `${packet.documentId}/${packet.revision}`
}

export function counterpartySections(packet: Packet): Section[] {
  return packet.sections.filter(section => section.scope === '对方可阅')
}

export function loadDocket(storage: Storage): Docket {
  const saved = storage.getItem(storageKey)
  if (!saved) return { reviews: [], deliveries: [], replies: [], dispatches: [], continuations: [] }
  const docket = JSON.parse(saved) as Docket
  return {
    ...docket,
    replies: docket.replies ?? [],
    dispatches: docket.dispatches ?? [],
    continuations: docket.continuations ?? [],
  }
}

export function updateDocket(storage: Storage, change: (current: Docket) => void): Docket {
  const current = loadDocket(storage)
  change(current)
  storage.setItem(storageKey, JSON.stringify(current))
  return current
}

export function register(docket: Docket, packet: Packet) {
  if (docket.reviews.some(review => packetKey(review.packet) === packetKey(packet))) {
    throw new Error('同一合同和版本已经登记，请打开原审阅记录')
  }
  docket.reviews.push({ packet, state: '待审阅', reason: '' })
}

export function issue(docket: Docket, key: string, date: string) {
  const review = pendingReview(docket, key)
  const { documentId, revision, counterparty } = review.packet
  const sections = counterpartySections(review.packet)
  if (!sections.length) throw new Error('材料没有可交付正文，无法签发')
  const copy = { reference: key, documentId, revision, counterparty, sections, issuedAt: date }
  docket.deliveries.push({ copy, acknowledgedAt: null, archivedAt: null })
  review.state = '已签发'
}

export function returnForChange(docket: Docket, key: string, reason: string) {
  const review = pendingReview(docket, key)
  review.reason = text(reason, '退回原因', 1000)
  review.state = '已退回'
}

function pendingReview(docket: Docket, key: string): Review {
  const review = docket.reviews.find(item => packetKey(item.packet) === key)
  if (!review || review.state !== '待审阅') throw new Error('这份材料已办结，请重新打开记录核对')
  return review
}

export function acknowledge(docket: Docket, reference: string, date: string) {
  const delivery = findDelivery(docket, reference)
  if (!delivery.acknowledgedAt) delivery.acknowledgedAt = date
}

export function archiveCopy(docket: Docket, reference: string, date: string) {
  const delivery = findDelivery(docket, reference)
  if (!delivery.acknowledgedAt) throw new Error('请先登记收件回执')
  if (!delivery.archivedAt) delivery.archivedAt = date
}

function findDelivery(docket: Docket, reference: string): Delivery {
  const delivery = docket.deliveries.find(item => item.copy.reference === reference)
  if (!delivery) throw new Error('请先选中要办理的签发件')
  return delivery
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error('签发或收件时间无效')
  }
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf()) || date.toISOString() !== value) throw new Error('签发或收件时间无效')
  return value
}

export function readCopy(input: string): Copy {
  const raw = parseDocument(input, '交付件')
  const { documentId, revision, counterparty, sections } = parsePacket(raw)
  const reference = `${documentId}/${revision}`
  // 续办实件沿用原审阅版本，编号另带实件类型；普通签发件保持原编号。
  if (typeof raw.reference !== 'string' || (raw.reference !== reference && !raw.reference.startsWith(`${reference}-`))) {
    throw new Error('该文件无法作为交付件查阅')
  }
  if (sections.some(section => section.scope !== '对方可阅')) {
    throw new Error('该文件无法作为交付件查阅')
  }
  return {
    reference: raw.reference,
    documentId,
    revision,
    counterparty,
    sections,
    issuedAt: timestamp(raw.issuedAt),
    ...(raw.kind === undefined ? {} : { kind: copyKind(raw.kind) }),
    ...(raw.originalReference === undefined ? {} : { originalReference: referenceId(raw.originalReference, '原签发件编号') }),
    ...(raw.basisReference === undefined ? {} : { basisReference: referenceId(raw.basisReference, '新日期签发件编号') }),
  }
}

function copyKind(value: unknown): CopyKind {
  const kind = copyKinds.find(candidate => candidate === value)
  if (!kind) throw new Error('实件类型无效')
  return kind
}

export async function makeReceipt(copy: Copy): Promise<Receipt> {
  return { reference: copy.reference, copyDigest: await copyDigest(copy), acknowledgedAt: new Date().toISOString() }
}

export async function verifyReceipt(input: string, copy: Copy): Promise<Receipt> {
  const raw = parseDocument(input, '收件回执')
  const digest = await copyDigest(copy)
  if (raw.reference !== copy.reference || raw.copyDigest !== digest) throw new Error('该回执与选中的签发件不匹配')
  const acknowledgedAt = timestamp(raw.acknowledgedAt)
  if (acknowledgedAt < copy.issuedAt) throw new Error('收件时间早于签发时间')
  return { reference: copy.reference, copyDigest: digest, acknowledgedAt }
}

async function copyDigest(copy: Copy): Promise<string> {
  const stable = readCopy(JSON.stringify(copy))
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(stable)))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function recordReceipt(docket: Docket, receipt: Receipt) {
  const delivery = findDelivery(docket, receipt.reference)
  if (delivery.archivedAt) throw new Error('该签发件已经归档')
  if (delivery.receipt) {
    if (delivery.receipt.acknowledgedAt !== receipt.acknowledgedAt) throw new Error('该签发件已有收件回执')
    return
  }
  delivery.receipt = receipt
  delivery.acknowledgedAt = receipt.acknowledgedAt
}

function replyFields(copy: Copy, sectionId: unknown, replacement: unknown) {
  const id = editionId(sectionId, '回传段落')
  if (!copy.sections.some(section => section.id === id)) throw new Error('签发件里没有这个段落')
  return { sectionId: id, replacement: text(replacement, '拟改正文', 2000) }
}

export async function makeReturnedEdit(copy: Copy, sectionId: string, replacement: string): Promise<ReturnedEdit> {
  const fields = replyFields(copy, sectionId, replacement)
  return { reference: copy.reference, copyDigest: await copyDigest(copy), ...fields }
}

export async function verifyReturnedEdit(input: string, copy: Copy): Promise<ReturnedEdit> {
  const raw = parseDocument(input, '修订回传')
  const digest = await copyDigest(copy)
  if (raw.reference !== copy.reference || raw.copyDigest !== digest) throw new Error('修订回传与选中的签发件不匹配')
  return { reference: copy.reference, copyDigest: digest, ...replyFields(copy, raw.sectionId, raw.replacement) }
}

export function saveReturnedEdit(docket: Docket, edit: ReturnedEdit) {
  findDelivery(docket, edit.reference)
  const same = docket.replies.some(({ edit: known }) =>
    known.reference === edit.reference && known.sectionId === edit.sectionId && known.replacement === edit.replacement,
  )
  if (!same) docket.replies.push({ edit, nextReference: null })
}

/**
 * 从实际来件查回原签发件、对应的审阅记录和续审办理记录。
 * 只凭来件自己的编号与摘要定位，不依赖当前选中的签发件。
 */
export function locateReturnedEdit(docket: Docket, edit: ReturnedEdit): LocatedReturn {
  const delivery = docket.deliveries.find(item => item.copy.reference === edit.reference)
  const review = docket.reviews.find(item => packetKey(item.packet) === edit.reference)
  if (!delivery || !review) throw new Error('来件对应的签发件不在本机台账里，请先找回原签发记录')
  if (!delivery.copy.sections.some(section => section.id === edit.sectionId)) {
    throw new Error('来件引用的段落不在该签发件里')
  }
  return { edit, delivery, review }
}

export function continuationFor(docket: Docket, edit: ReturnedEdit): Continuation | undefined {
  return docket.continuations.find(item =>
    item.edit.reference === edit.reference &&
    item.edit.sectionId === edit.sectionId &&
    item.edit.replacement === edit.replacement,
  )
}

/**
 * 不先挑签发件，直接从收到的实际来件查回原件：按来件里的编号找到签发件，
 * 再用该签发件的正文摘要核对来件确实出自它。
 */
export async function openReturnedEdit(docket: Docket, input: string): Promise<LocatedReturn> {
  const raw = parseDocument(input, '修订回传')
  const reference = typeof raw.reference === 'string' ? raw.reference : ''
  const delivery = docket.deliveries.find(item => item.copy.reference === reference)
  if (!delivery) throw new Error('来件对应的签发件不在本机台账里，请先找回原签发记录')
  const edit = await verifyReturnedEdit(input, delivery.copy)
  return locateReturnedEdit(docket, edit)
}

function withinOriginal(review: Review): boolean {
  return review.state === '已签发' || review.state === '待审阅'
}

/**
 * 按实际来件续办原审阅：地点单件（提供原审阅范围内的地点正文）或合件
 * （同时补核地点并沿用原已签实件的新日期）。
 * 同一来件只能办出一份实件，已经办过的再提交不产生新出件。
 */
export function continueFromReturn(
  docket: Docket,
  edit: ReturnedEdit,
  options: ContinuationOptions,
): ContinuationResult {
  const located = locateReturnedEdit(docket, edit)
  const kind = copyKind(options.kind)
  const existing = continuationFor(docket, edit)
  if (existing) {
    if (existing.kind !== kind) {
      throw new Error(`同一来件已经办出${existing.kind}，不能再办出另一种格式`)
    }
    return { created: false, reference: existing.deliveryReference, kind: existing.kind }
  }
  if (!withinOriginal(located.review)) throw new Error('原审阅已经办结，不能再续办实际来件')
  const basis = findDelivery(docket, options.basisReference)
  if (basis.copy.documentId !== located.delivery.copy.documentId) throw new Error('新日期所依据的实件不属于同一合同')
  if (basis.copy.reference === located.delivery.copy.reference) throw new Error('请选择已经签出新日期的后续实件，不能沿用来件自身')
  if (timestamp(options.issuedAt) < basis.copy.issuedAt) throw new Error('实件签发时间不能早于新日期所依据的实件')
  // 原审阅里只补核一份地点正文，其余正文不得借新件重发。
  const location = located.review.packet.sections.find(section => section.id === edit.sectionId)
  if (!location || location.scope !== '对方可阅') throw new Error('这份来件只能补核原审阅中对方可阅的地点正文')
  // 合件只并入新日期实件里对方可阅的正文：R2 的内部地点写法不随件交阅。
  const basisSections = counterpartySections(basis.copy).filter(section => section.id !== location.id)
  if (kind === '合件' && !basisSections.length) throw new Error('新日期实件没有可交付正文，无法合成合件')
  const sections: Section[] = kind === '合件'
    ? [{ ...location, text: edit.replacement }, ...basisSections]
    : [{ ...location, text: edit.replacement }]
  const reference = awaitableKey(docket, located.review.packet, location.id, kind)
  const copy: Copy = {
    reference,
    documentId: located.delivery.copy.documentId,
    revision: located.review.packet.revision,
    counterparty: located.delivery.copy.counterparty,
    sections,
    issuedAt: timestamp(options.issuedAt),
    kind,
    originalReference: located.delivery.copy.reference,
    basisReference: basis.copy.reference,
  }
  readCopy(JSON.stringify(copy))
  docket.deliveries.push({ copy, acknowledgedAt: null, archivedAt: null })
  docket.continuations.push({
    edit,
    kind,
    originalReference: located.delivery.copy.reference,
    basisReference: basis.copy.reference,
    deliveryReference: reference,
    createdAt: options.issuedAt,
    createdBy: options.operator ?? '',
    confirmation: '待核',
    confirmedAt: null,
    confirmedBy: '',
  })
  return { created: true, reference, kind }
}

/** 续办实件的编号：沿用原审阅版本，用实件类型区分，不占用后续修订版本号。 */
function awaitableKey(docket: Docket, packet: Packet, sectionId: string, kind: CopyKind): string {
  const base = `${packet.documentId}/${packet.revision}-${kind === '地点单件' ? 'LOC' : 'MERGED'}-${sectionId}`
  if (!docket.deliveries.some(item => item.copy.reference === base)) return base
  let suffix = 2
  while (docket.deliveries.some(item => item.copy.reference === `${base}-${suffix}`)) suffix++
  return `${base}-${suffix}`
}

export type ContinuationReview = { confirmation: '待核' | '已核'; reference: string; note: string }

/**
 * 另一位经办核对同一次办事的实际结果：可确认第一次办出的实件，
 * 或暂留待核；不能借这次核对再办出另一种格式的地点件。
 */
export function reviewContinuation(
  docket: Docket,
  continued: Continuation,
  decision: '确认' | '暂留',
  date: string,
  operator = '',
): ContinuationReview {
  const record = docket.continuations.find(item =>
    item.edit.reference === continued.edit.reference &&
    item.edit.sectionId === continued.edit.sectionId &&
    item.edit.replacement === continued.edit.replacement,
  )
  if (!record) throw new Error('这份实际来件还没有续办记录')
  if (record.confirmation === '已核') throw new Error('这次实际结果已经核对，不能重复核对')
  if (decision !== '确认' && decision !== '暂留') throw new Error('请选择确认或暂留这次实际结果')
  if (decision === '确认') {
    const delivery = findDelivery(docket, record.deliveryReference)
    if (!delivery.acknowledgedAt) throw new Error('还没收到第一份实际新件的收件回执，暂不能核回实际结果')
    record.confirmation = '已核'
    record.confirmedAt = timestamp(date)
    record.confirmedBy = operator
    // 第二份核对只记录第一位经办真正办出的实件，不新出一份地点件。
    return { confirmation: '已核', reference: record.deliveryReference, note: '收件回执已能核回第一次的实际结果。' }
  }
  return { confirmation: '待核', reference: record.deliveryReference, note: '暂留待核，未改动实际出件。' }
}

/** 原经办换回原来件重开 R1 交付记录时看到的续审办理摘要。 */
export function continuationLedger(docket: Docket, originalReference: string) {
  return docket.continuations
    .filter(item => item.originalReference === originalReference)
    .map(item => ({
      kind: item.kind,
      reference: item.deliveryReference,
      basisReference: item.basisReference,
      confirmation: item.confirmation,
      from: item.edit.sectionId,
    }))
}

export function createRevisedPacket(docket: Docket, edit: ReturnedEdit, version: string): string {
  const candidate = docket.replies.find(item => item.edit.reference === edit.reference &&
    item.edit.sectionId === edit.sectionId && item.edit.replacement === edit.replacement)
  if (!candidate) throw new Error('请先登记修订回传')
  if (candidate.nextReference) return candidate.nextReference
  const original = docket.reviews.find(item => packetKey(item.packet) === edit.reference)
  if (!original || original.state !== '已签发') throw new Error('签发原件无法找到')
  const packet: Packet = {
    ...original.packet,
    revision: editionId(version, '后续材料版本'),
    sections: original.packet.sections.map(section => section.id === edit.sectionId && section.scope === '对方可阅'
      ? { ...section, text: edit.replacement }
      : section),
  }
  register(docket, packet)
  const key = packetKey(packet)
  candidate.nextReference = key
  return key
}

export function registerDispatch(docket: Docket, id: string, references: string[], date: string) {
  id = editionId(id, '交接批号')
  if (!references.length || references.length > 20) throw new Error('请选择 1 至 20 份签发件')
  if (docket.dispatches.some(item => item.id === id)) throw new Error('交接批号已经存在，请打开原批次')
  const copies = [...new Set(references)].map(reference => findDelivery(docket, reference).copy)
  const recipient = copies[0].counterparty
  if (copies.some(copy => copy.counterparty !== recipient)) throw new Error('请将不同交付对象分开交接')
  const encoded = JSON.stringify({ batch: id, recipient, copies }, null, 2)
  readDispatchFile(encoded)
  docket.dispatches.push({ id, recipient, references: copies.map(copy => copy.reference), createdAt: date })
}

export function downloadDispatch(docket: Docket, id: string) {
  const dispatch = docket.dispatches.find(item => item.id === id)
  if (!dispatch) throw new Error('交接批次不存在')
  const copies = dispatch.references.map(reference => findDelivery(docket, reference).copy)
  downloadJson({ batch: dispatch.id, recipient: dispatch.recipient, copies }, `${dispatch.id}-dispatch.json`)
}

type DispatchFile = { batch: string; recipient: string; copies: Copy[] }

export function readDispatchFile(input: string): DispatchFile {
  const raw = parseDocument(input, '合同交接包', 2 * 1024 * 1024)
  const batch = editionId(raw.batch, '交接批号')
  const recipient = text(raw.recipient, '交付对象', 120)
  if (!Array.isArray(raw.copies) || !raw.copies.length || raw.copies.length > 20) throw new Error('交接包需要包含 1 至 20 份签发件')
  const copies = raw.copies.map(value => readCopy(JSON.stringify(value)))
  if (new Set(copies.map(copy => copy.reference)).size !== copies.length || copies.some(copy => copy.counterparty !== recipient)) {
    throw new Error('交接包内的签发件重复或交付对象不一致')
  }
  return { batch, recipient, copies }
}

export function downloadJson(value: Copy | Receipt | ReturnedEdit | DispatchFile, filename: string) {
  const body = JSON.stringify(value, null, 2)
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.download = filename
  anchor.href = url
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCopy(copy: Copy) {
  downloadJson(copy, `${copy.documentId}-${copy.revision}.json`)
}
