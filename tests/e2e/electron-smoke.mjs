import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright-core'

const userData = mkdtempSync(join(tmpdir(), 'tomato-e2e-'))
const errors = []
let app

try {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, TOMATO_USER_DATA: userData }
  })

  const page = await app.firstWindow()
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(String(error)))

  await page.waitForSelector('.composer', { timeout: 30000 })
  assert.equal(await page.title(), '番茄待办')
  assert.match(await page.locator('h1').first().innerText(), /全部待办/)

  // 新建待办
  await page.fill('[data-testid="composer-title"]', 'E2E 冒烟任务')
  await page.fill('[data-testid="composer-content"]', '验证桌面端主要交互')
  await page.click('[data-testid="composer-urgency"]')
  await page.click('[data-testid="composer-urgency-option-urgent"]')
  await page.click('[data-testid="composer-submit"]')
  await page.waitForSelector('[data-testid="todo-item"]')
  assert.equal(
    (await page.locator('[data-testid="todo-item"] .todo-title').first().innerText()).trim(),
    'E2E 冒烟任务'
  )
  assert.equal(await page.locator('[data-testid="todo-pin"]').count(), 1, '桌面端仍可固定便签')

  // 勾选完成并验证实际完成状态
  await page.click('[data-testid="todo-check"]')
  await page.waitForTimeout(250)
  assert.equal(
    await page.locator('[data-testid="todo-item"]').first().getAttribute('data-completed'),
    'true'
  )

  // 打开详情面板，切换状态和分组
  await page.click('[data-testid="todo-item"]')
  await page.waitForSelector('[data-testid="detail-panel"]')
  assert.equal(await page.locator('[data-testid="detail-pin"]').count(), 1, '桌面详情仍可固定便签')
  assert.equal(await page.locator('.detail-note-style').count(), 1, '桌面详情仍有便签样式')
  assert.equal(
    await page.locator('[data-testid="detail-title-view"]').innerText(),
    'E2E 冒烟任务'
  )
  // 详情默认是只读预览：编辑框不存在，点铅笔图标后才出现
  assert.equal(await page.locator('[data-testid="detail-content"]').count(), 0)
  await page.click('[data-testid="detail-edit"]')
  await page.waitForSelector('[data-testid="detail-content"]')
  await page.fill('[data-testid="detail-content"]', '预览改编辑的正文')
  await page.click('[data-testid="detail-save"]')
  await page.waitForSelector('[data-testid="detail-content-view"]')
  await page.waitForTimeout(250)
  assert.match(
    await page.locator('[data-testid="detail-content-view"]').innerText(),
    /预览改编辑的正文/
  )
  // 大图在侧栏预览与居中弹框中等比缩放，长正文可以滚动。
  await page.click('[data-testid="detail-edit"]')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 2200
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#e86b4a'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.locator('[data-testid="detail-panel"] [data-testid="rich-image-input"]').setInputFiles({
    name: 'large.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')
  })
  await page.waitForFunction(() => document.querySelector('[data-testid="detail-content"]')?.value.includes('data:image/'))
  const imageDraft = await page.locator('[data-testid="detail-content"]').inputValue()
  await page.fill('[data-testid="detail-content"]', `${imageDraft}\n${'长内容用于验证滚动\n\n'.repeat(100)}`)
  assert.equal(await page.locator('[data-testid="detail-content"]').evaluate((el) => el.scrollHeight > el.clientHeight), true, '编辑区长内容可滚动')
  await page.locator('[data-testid="attachment-input"]').setInputFiles({
    name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft attachment')
  })
  await page.waitForSelector('[data-testid="attachment-item"]')
  await page.click('[data-testid="rich-mode-split"]')
  await page.waitForSelector('[data-testid="rich-preview"] img')
  const assertImageFits = async () => {
    const layout = await page.locator('[data-testid="rich-preview"] img').evaluate((img) => {
      const container = img.closest('.rich-preview')
      const image = img.getBoundingClientRect()
      const preview = container.getBoundingClientRect()
      return { width: image.width, height: image.height, previewWidth: preview.width, viewportHeight: innerHeight }
    })
    assert.ok(layout.width <= layout.previewWidth, '图片不应超出预览宽度')
    assert.ok(layout.height <= layout.viewportHeight * 0.5 + 1, '高图应缩放到可视区域')
  }
  await assertImageFits()
  assert.equal(await page.locator('[data-testid="rich-preview"]').evaluate((el) => el.scrollHeight > el.clientHeight), true, '预览区长内容可滚动')
  const draft = await page.locator('[data-testid="detail-content"]').inputValue()
  await page.click('[data-testid="detail-expand"]')
  const modal = page.locator('[data-testid="detail-panel"]')
  assert.equal(await modal.getAttribute('role'), 'dialog')
  const box = await modal.boundingBox()
  const viewportWidth = await page.evaluate(() => innerWidth)
  assert.ok(Math.abs(box.x + box.width / 2 - viewportWidth / 2) < 3, '弹框水平居中')
  assert.equal(await page.locator('[data-testid="detail-content"]').inputValue(), draft, '展开时保留正文草稿')
  assert.equal(await page.locator('[data-testid="attachment-item"]').count(), 1, '展开时保留附件草稿')
  await page.click('[data-testid="rich-mode-preview"]')
  await assertImageFits()
  await page.click('[data-testid="rich-mode-edit"]')
  await page.locator('[data-testid="detail-content"]').focus()
  await page.keyboard.press('Escape')
  assert.equal(await modal.getAttribute('role'), null, 'Esc 返回侧栏而不取消编辑')
  assert.equal(await page.locator('[data-testid="detail-content"]').inputValue(), draft, '收起时保留草稿')
  await page.click('[data-testid="detail-expand"]')
  await page.click('[data-testid="detail-save"]')
  await page.waitForSelector('[data-testid="detail-content-view"] img')
  assert.equal(await page.locator('[data-testid="detail-attachments-view"] [data-testid="attachment-item"]').count(), 1)
  await page.click('[data-testid="detail-expand"]')
  assert.equal(await page.locator('[data-testid="detail-content-view"] img').evaluate((img) => {
    return img.getBoundingClientRect().width <= img.closest('.detail-content-view').getBoundingClientRect().width
  }), true, '保存后侧栏图片不溢出')
  await page.click('[data-testid="detail-check"]')
  await page.waitForTimeout(250)
  assert.equal(await page.locator('[data-testid="detail-check"]').getAttribute('aria-checked'), 'false')

  // 番茄专注弹层
  await page.click('[data-testid="detail-pomodoro"]')
  await page.waitForSelector('[data-testid="pomodoro-overlay"]')
  assert.match(await page.locator('[data-testid="pomodoro-time"]').innerText(), /^\d{2}:\d{2}$/)
  await page.click('[data-testid="pomodoro-close"]')

  // 右键菜单
  await page.locator('[data-testid="todo-item"]').first().click({ button: 'right' })
  await page.waitForSelector('[data-testid="context-menu"]')
  await page.keyboard.press('Escape')

  // 归档与归档视图
  await page.click('[data-testid="detail-archive"]')
  await page.waitForTimeout(250)
  await page.click('[data-testid="archived-toggle"]')
  await page.waitForSelector('.archived-items [data-testid="todo-item"]')

  // 设置中的 WebDAV 与 MCP 页签
  await page.click('[data-testid="header-settings"]')
  await page.waitForSelector('[data-testid="settings-modal"]')
  await page.click('[data-testid="settings-tab-webdav"]')
  assert.equal(await page.locator('[data-testid="setting-webdav-url"]').isVisible(), true)
  await page.click('[data-testid="settings-tab-mcp"]')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('[data-testid="setting-mcp-config"]').isVisible(), true)
  await page.click('[data-testid="modal-close"]')

  // AI 回顾面板（未配置接口时给出配置引导）
  await page.click('[data-testid="header-ai"]')
  await page.waitForSelector('[data-testid="ai-panel"]')
  assert.equal(await page.locator('.ai-config-warning').isVisible(), true)
  await page.click('[data-testid="ai-close"]')

  // 主题切换
  const before = await page.evaluate(() => document.documentElement.dataset.theme)
  await page.click('[data-testid="theme-toggle"]')
  await page.waitForTimeout(200)
  const after = await page.evaluate(() => document.documentElement.dataset.theme)
  assert.notEqual(before, after)

  // 全局搜索
  await page.fill('[data-testid="search-input"]', '不存在的关键词')
  await page.waitForTimeout(200)
  assert.match(await page.locator('.summary-hint').innerText(), /搜索/)
  await page.fill('[data-testid="search-input"]', '')

  assert.deepEqual(errors, [], `渲染进程存在错误: ${errors.join('\n')}`)
  console.log('Electron E2E smoke passed: create / complete / detail / pomodoro / context menu / archive / settings / AI / theme / search')
} finally {
  await app?.evaluate(({ app }) => app.exit(0)).catch(() => undefined)
  await app?.close().catch(() => undefined)
  rmSync(userData, { recursive: true, force: true })
}
