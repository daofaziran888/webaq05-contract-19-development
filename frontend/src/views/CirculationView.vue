<template>
  <section class="page circulation">
    <div class="page-head"><h2>合同材料流转</h2></div>
    <section class="desk-panel" aria-labelledby="intake-title">
      <h3 id="intake-title">收件登记</h3>
      <div class="desk-actions">
        <button class="btn" type="button" @click="input = JSON.stringify(samplePacket, null, 2)">填入示例材料</button>
        <label>从文件选择 <input type="file" accept="application/json,.json" @change="chooseFile" /></label>
      </div>
      <label class="desk-field">材料 JSON
        <textarea v-model="input" rows="5" spellcheck="false" />
      </label>
      <button class="btn primary" type="button" @click="receive">登记材料</button>
    </section>

    <p v-if="message" class="desk-feedback" role="status">{{ message }}</p>
    <section class="desk-panel" aria-labelledby="review-title">
      <h3 id="review-title">审阅记录</h3>
      <label v-if="docket.reviews.length" class="desk-field">合同与版本
        <select v-model="reviewKey" @change="reason = ''">
          <option value="">请选择材料</option>
          <option v-for="review in docket.reviews" :key="packetKey(review.packet)" :value="packetKey(review.packet)">
            {{ packetKey(review.packet) }} · {{ review.state }}
          </option>
        </select>
      </label>
      <p v-else>还没有登记的材料。</p>
      <template v-if="current">
        <p>交付对象 {{ current.packet.counterparty }}</p>
        <div class="desk-columns">
          <section aria-label="经办原件">
            <h4>经办原件</h4>
            <ContractSections :sections="current.packet.sections" show-scope />
          </section>
          <section aria-label="交付预览">
            <h4>交付预览</h4>
            <ContractSections v-if="visibleSections.length" :sections="visibleSections" />
            <p v-else>没有可交付正文。</p>
          </section>
        </div>
        <template v-if="current.state === '待审阅'">
          <button class="btn primary" type="button" @click="issueCurrent">签发给交付对象</button>
          <label class="desk-field">退回原因 <input v-model="reason" maxlength="1000" /></label>
          <button class="btn" type="button" @click="returnCurrent">退回材料</button>
        </template>
        <div v-else-if="originalLedger.length" aria-label="这个审阅的续审记录">
          <h4>按来件续审办出的实件</h4>
          <ul class="reply-list">
            <li v-for="item in originalLedger" :key="item.reference">
              {{ item.kind }} · {{ item.reference }} · 新日期依据 {{ item.basisReference }} · {{ item.confirmation }}
              <button class="btn" type="button" @click="deliveryKey = item.reference">查看实件</button>
            </li>
          </ul>
        </div>
        <p v-else-if="current.reason">退回原因 {{ current.reason }}</p>
      </template>
    </section>

    <section class="desk-panel" aria-labelledby="delivery-title">
      <h3 id="delivery-title">签发和归档</h3>
      <RouterLink to="/delivery-reader">打开交付件查验页</RouterLink>
      <label v-if="docket.deliveries.length" class="desk-field">签发编号
        <select v-model="deliveryKey">
          <option value="">请选择签发件</option>
          <option v-for="item in docket.deliveries" :key="item.copy.reference" :value="item.copy.reference">
            {{ item.copy.reference }} · {{ item.copy.counterparty }}
          </option>
        </select>
      </label>
      <p v-else>还没有签发件。</p>
      <article v-if="delivery" aria-label="交付件">
        <p>{{ delivery.copy.reference }} · {{ delivery.copy.counterparty }}</p>
        <p v-if="delivery.copy.kind">
          实件类型 {{ delivery.copy.kind }} · 续审原件 {{ delivery.copy.originalReference }} · 新日期依据 {{ delivery.copy.basisReference }}
        </p>
        <ContractSections :sections="delivery.copy.sections" />
        <div v-if="deliveryLedger.length" aria-label="原来件的续审记录">
          <h4>原来件的续审记录</h4>
          <ul class="reply-list">
            <li v-for="item in deliveryLedger" :key="item.reference">
              {{ item.kind }} · {{ item.reference }} · 新日期依据 {{ item.basisReference }} · {{ item.confirmation }}
            </li>
          </ul>
        </div>
        <p v-if="delivery.acknowledgedAt">已登记收件回执<span v-if="delivery.receipt">（文件已核对）</span></p>
        <p v-else>交付未确认</p>
        <p v-if="delivery.archivedAt">已归档</p>
        <div class="desk-actions">
          <button class="btn" type="button" @click="downloadCopy(delivery.copy)">下载交付件</button>
          <button class="btn" type="button" :disabled="!!delivery.acknowledgedAt" @click="markReceived">手工登记收件回执</button>
          <label>核对收件回执文件 <input type="file" accept="application/json,.json" :disabled="!!delivery.archivedAt" @change="checkReceiptFile" /></label>
          <button class="btn" type="button" :disabled="!delivery.acknowledgedAt || !!delivery.archivedAt" @click="markArchived">归档交付件</button>
        </div>
      </article>
    </section>
    <section class="desk-panel" aria-labelledby="dispatch-title">
      <h3 id="dispatch-title">交接批次</h3>
      <form v-if="docket.deliveries.length" @submit.prevent="createDispatch">
        <label class="desk-field">交接批号 <input v-model="dispatchId" required maxlength="48" /></label>
        <fieldset>
          <legend>选入签发件</legend>
          <div v-for="item in docket.deliveries" :key="item.copy.reference">
            <label><input v-model="dispatchReferences" type="checkbox" :value="item.copy.reference" /> {{ item.copy.reference }} · {{ item.copy.counterparty }}</label>
          </div>
        </fieldset>
        <button class="btn" type="submit">登记交接批次</button>
      </form>
      <p v-else>签发后可将多份材料整理为一个交接包。</p>
      <ul class="reply-list">
        <li v-for="item in docket.dispatches" :key="item.id">
          {{ item.id }} · {{ item.recipient }} · {{ item.references.length }} 份
          <button class="btn" type="button" @click="exportDispatch(item.id)">下载交接包</button>
        </li>
      </ul>
    </section>
    <section class="desk-panel" aria-labelledby="inbound-title">
      <h3 id="inbound-title">按回传来件查原件</h3>
      <p>手上有收件人交回的实际来件时，不必先挑签发件：载入来件即可找回原签发件、对应的审阅记录和可继续办理的地方。</p>
      <label>选择回传来件 <input type="file" accept="application/json,.json" @change="openInboundReturn" /></label>
      <template v-if="inboundDelivery">
        <p>
          原件 {{ inboundDelivery.copy.reference }} · {{ inboundDelivery.copy.counterparty }} ·
          审阅状态 {{ inboundReview?.state }} · 实件交付{{ inboundDelivery.acknowledgedAt ? '已确认' : '未确认' }}
        </p>
        <p v-if="inboundEdit">
          来件提出的段落 {{ inboundEdit.sectionId }}（{{ inboundEdit.replacement }}）
        </p>
        <div v-for="pair in scopeChecks" :key="pair.label">
          {{ pair.label }}：{{ pair.detail }}
        </div>
        <div v-if="inboundContinuation" aria-label="这份来件的续办记录">
          <p>
            {{ inboundContinuation.kind }} · {{ inboundContinuation.deliveryReference }} ·
            新日期依据 {{ inboundContinuation.basisReference }} · {{ inboundContinuation.confirmation }}
          </p>
          <div class="desk-actions">
            <button class="btn" type="button" @click="confirmResult('确认')">核回第一次的实际结果</button>
            <button class="btn" type="button" @click="confirmResult('暂留')">暂留待核</button>
            <button class="btn" type="button" @click="openFirstResult">查看第一份实际新件</button>
          </div>
        </div>
        <form v-else-if="inboundEdit" @submit.prevent="issueContinuation">
          <label class="desk-field">实件类型
            <select v-model="continuationKind">
              <option value="地点单件">地点单件（按原审阅版本单独交出地点）</option>
              <option value="合件">合件（补核地点并沿用已签新日期）</option>
            </select>
          </label>
          <label class="desk-field">新日期所依据的已签实件
            <select v-model="continuationBasis" required>
              <option value="">请选择</option>
              <option v-for="item in sameDocumentDeliveries" :key="item.copy.reference" :value="item.copy.reference">
                {{ item.copy.reference }} · {{ item.copy.counterparty }}
              </option>
            </select>
          </label>
          <label class="desk-field">经办人 <input v-model="operator" maxlength="40" /></label>
          <button class="btn primary" type="submit">按实际来件提交</button>
        </form>
      </template>
    </section>
    <section v-if="delivery" class="desk-panel" aria-labelledby="reply-title">
      <h3 id="reply-title">办理修订回传</h3>
      <label>选择修订回传文件 <input type="file" accept="application/json,.json" @change="readReplyFile" /></label>
      <p v-if="!replies.length">此签发件没有登记回传。</p>
      <ul v-else class="reply-list">
        <li v-for="reply in replies" :key="JSON.stringify(reply.edit)">
          <p>{{ reply.edit.sectionId }} · {{ reply.edit.replacement }}</p>
          <button v-if="reply.nextReference" class="btn" type="button" @click="reviewKey = reply.nextReference || ''">打开后续材料</button>
          <form v-else @submit.prevent="revise(reply.edit, $event)">
            <label>后续版本 <input name="version" required maxlength="48" /></label>
            <button class="btn" type="submit">创建后续材料</button>
          </form>
        </li>
      </ul>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listRows } from '@/data/local-store'
import ContractSections from '@/components/ContractSections.vue'
import {
  acknowledge, archiveCopy, continuationFor, continuationLedger, continueFromReturn, counterpartySections,
  createRevisedPacket, downloadCopy, downloadDispatch, issue, loadDocket, openReturnedEdit, packetKey, readPacket,
  recordReceipt, register, registerDispatch, returnForChange, reviewContinuation, samplePacket, saveReturnedEdit,
  updateDocket, verifyReceipt, verifyReturnedEdit,
} from '@/domain/material-circulation'
import type { CopyKind, Docket, LocatedReturn, ReturnedEdit } from '@/domain/material-circulation'

const docket = ref<Docket>({ reviews: [], deliveries: [], replies: [], dispatches: [], continuations: [] })
const route = useRoute()
const input = ref('')
const message = ref('')
const reason = ref('')
const reviewKey = ref('')
const deliveryKey = ref('')
const dispatchId = ref('')
const dispatchReferences = ref<string[]>([])
const inbound = ref<Partial<LocatedReturn>>({})
const continuationKind = ref<CopyKind>('地点单件')
const continuationBasis = ref('')
const operator = ref('')
const current = computed(() => docket.value.reviews.find(review => packetKey(review.packet) === reviewKey.value))
const visibleSections = computed(() => current.value ? counterpartySections(current.value.packet) : [])
const delivery = computed(() => docket.value.deliveries.find(item => item.copy.reference === deliveryKey.value))
const inboundDelivery = computed(() => inbound.value.delivery)
const inboundEdit = computed(() => inbound.value.edit)
const inboundReview = computed(() => inbound.value.review)
const inboundContinuation = computed(() =>
  inbound.value.edit ? continuationFor(docket.value, inbound.value.edit) : undefined,
)
const deliveryLedger = computed(() => deliveryKey.value ? continuationLedger(docket.value, deliveryKey.value) : [])
const originalLedger = computed(() => reviewKey.value ? continuationLedger(docket.value, reviewKey.value) : [])
const sameDocumentDeliveries = computed(() => inboundDelivery.value
  ? docket.value.deliveries.filter(item => item.copy.documentId === inboundDelivery.value?.copy.documentId &&
    item.copy.reference !== inboundDelivery.value?.copy.reference)
  : [])
const scopeChecks = computed(() => {
  const continued = inboundContinuation.value
  if (!continued) return []
  const basis = docket.value.deliveries.find(item => item.copy.reference === continued.basisReference)
  if (continued.kind === '合件') {
    return [{
      label: '合件核验范围',
      detail: `补核地点与已签新日期 ${continued.basisReference}（${basis?.copy.sections.length ?? 0} 段）一并核验`,
    }]
  }
  return [
    { label: '地点单件核验范围', detail: `只含补核地点 ${continued.edit.sectionId}，须与已签新日期 ${continued.basisReference} 分别核验` },
    { label: '新日期另行核验', detail: basis ? `按 ${basis.copy.reference} 单独核对新日期` : '找不到新日期依据的实件' },
  ]
})

const replies = computed(() => docket.value.replies.filter(item => item.edit.reference === deliveryKey.value))

function refresh() {
  try {
    docket.value = loadDocket(localStorage)
  } catch {
    message.value = '本地材料记录无法读取，请保留原记录以备核查。'
  }
}

function prepareSource() {
  const contract = route.query.contract
  if (typeof contract !== 'string' || !contract) return
  const rows = listRows('clause').filter(row => row['文档编号'] === contract && row.status === '已核准')
  if (!rows.length) {
    message.value = '这份合同没有已核准条款。'
    return
  }
  input.value = JSON.stringify({
    documentId: contract,
    revision: '',
    counterparty: '',
    sections: rows.map(row => ({
      id: `clause-${row.id}`,
      text: String(row['条款正文'] ?? ''),
      format: '正文',
      scope: '仅供经办',
    })),
  }, null, 2)
  message.value = '已载入核准条款。请确认版本、交付对象及每段的阅览范围。'
}

onMounted(() => {
  refresh()
  prepareSource()
  window.addEventListener('storage', refresh)
})
onUnmounted(() => window.removeEventListener('storage', refresh))

async function chooseFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    if (file.size > 256 * 1024) throw new Error('材料超过 256 KiB')
    input.value = await file.text()
    message.value = '文件已载入，确认内容后登记。'
  } catch (error) {
    message.value = error instanceof Error ? error.message : '文件无法读取'
  } finally {
    target.value = ''
  }
}

function change(action: (current: Docket) => void, feedback: string): boolean {
  try {
    docket.value = updateDocket(localStorage, action)
    message.value = feedback
    return true
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料无法办理'
    return false
  }
}

function receive() {
  let key = ''
  if (change(data => {
    const packet = readPacket(input.value)
    register(data, packet)
    key = packetKey(packet)
  }, '材料已登记。')) {
    reviewKey.value = key
    reason.value = ''
    input.value = ''
  }
}

function issueCurrent() {
  if (change(data => issue(data, reviewKey.value, new Date().toISOString()), '交付件已签发。')) {
    deliveryKey.value = reviewKey.value
  }
}

function returnCurrent() {
  if (change(data => returnForChange(data, reviewKey.value, reason.value), '材料已退回。')) reason.value = ''
}

async function checkReceiptFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  const copy = delivery.value?.copy
  if (!copy || !file) return
  try {
    if (file.size > 8192) throw new Error('收件回执文件超过 8 KiB')
    const receipt = await verifyReceipt(await file.text(), copy)
    if (deliveryKey.value !== copy.reference) throw new Error('选中的签发件已改变，请重新选择回执文件')
    change(data => recordReceipt(data, receipt), '收件回执文件已核对。')
  } catch (error) {
    message.value = error instanceof Error ? error.message : '收件回执无法核对'
  } finally {
    target.value = ''
  }
}

async function readReplyFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    if (file.size > 16 * 1024) throw new Error('修订回传文件超过 16 KiB')
    const contents = await file.text()
    const copy = delivery.value?.copy
    if (copy) {
      // 当前选中的签发件若对不上，就按来件本身找回原件，而不是直接报不匹配。
      try {
        const edit = await verifyReturnedEdit(contents, copy)
        change(data => saveReturnedEdit(data, edit), '修订回传已登记。')
        return
      } catch (error) {
        if (!(error instanceof Error) || !/不匹配/.test(error.message)) throw error
      }
    }
    await locateInbound(contents)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '修订回传无法办理'
  } finally {
    target.value = ''
  }
}

async function openInboundReturn(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  try {
    if (file.size > 16 * 1024) throw new Error('修订回传文件超过 16 KiB')
    await locateInbound(await file.text())
  } catch (error) {
    message.value = error instanceof Error ? error.message : '回传来件无法打开'
  } finally {
    target.value = ''
  }
}

async function locateInbound(contents: string) {
  const located = await openReturnedEdit(docket.value, contents)
  inbound.value = located
  continuationKind.value = '地点单件'
  continuationBasis.value = ''
  reviewKey.value = packetKey(located.review.packet)
  deliveryKey.value = located.delivery.copy.reference
  reason.value = ''
  message.value = `已从来件找回原件 ${located.delivery.copy.reference}。`
}

function issueContinuation() {
  if (!inboundEdit.value) return
  const edit = inboundEdit.value
  let feedback = ''
  if (change(data => {
    const result = continueFromReturn(data, edit, {
      kind: continuationKind.value,
      basisReference: continuationBasis.value,
      issuedAt: new Date().toISOString(),
      operator: operator.value,
    })
    feedback = result.created
      ? `已按实际来件办出${result.kind} ${result.reference}。`
      : `这份来件已经办出${result.kind} ${result.reference}，没有产生新出件。`
  }, '')) {
    message.value = feedback
    deliveryKey.value = inboundContinuation.value?.deliveryReference
      || docket.value.continuations.find(item => item.edit.sectionId === edit.sectionId)?.deliveryReference
      || deliveryKey.value
  }
}

function confirmResult(decision: '确认' | '暂留') {
  const record = inboundContinuation.value
  if (!record) return
  change(data => {
    const result = reviewContinuation(data, record, decision, new Date().toISOString(), operator.value)
    message.value = result.note
  }, '')
}
function openFirstResult() {
  const record = inboundContinuation.value
  if (record) deliveryKey.value = record.deliveryReference
}

function revise(edit: ReturnedEdit, event: Event) {
  const form = event.target as HTMLFormElement
  const version = String(new FormData(form).get('version') ?? '')
  let next = ''
  if (change(data => { next = createRevisedPacket(data, edit, version) }, '后续材料已登记，等待审阅。')) {
    reviewKey.value = next
    reason.value = ''
  }
}

function createDispatch() {
  if (change(data => registerDispatch(data, dispatchId.value, dispatchReferences.value, new Date().toISOString()), '交接批次已登记。')) {
    dispatchId.value = ''
    dispatchReferences.value = []
  }
}

function exportDispatch(id: string) {
  try {
    downloadDispatch(loadDocket(localStorage), id)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '交接包无法下载'
  }
}

function markReceived() {
  change(data => acknowledge(data, deliveryKey.value, new Date().toISOString()), '收件回执已登记。')
}

function markArchived() {
  change(data => archiveCopy(data, deliveryKey.value, new Date().toISOString()), '交付件已归档。')
}
</script>

<style scoped>
.circulation { max-width: 72rem; }
.desk-panel { margin-block: 1rem; padding: 1rem; border: 1px solid #d7dee8; border-radius: .5rem; background: white; }
.desk-panel h3 { margin: 0 0 .8rem; }
.desk-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .6rem; }
.desk-field { display: grid; gap: .35rem; margin-block: .75rem; max-width: 44rem; }
.desk-field textarea, .desk-field input, .desk-field select { font: inherit; padding: .5rem; border: 1px solid #aab5c3; border-radius: .3rem; width: 100%; }
.desk-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 1rem; margin-block: .75rem; }
.desk-columns section { padding: .7rem; background: #f6f8fa; border-radius: .3rem; }
.desk-columns h4 { margin: 0; }
.desk-feedback { padding: .7rem; background: #eef4fc; }
.reply-list { padding-inline-start: 1.5rem; }
</style>
