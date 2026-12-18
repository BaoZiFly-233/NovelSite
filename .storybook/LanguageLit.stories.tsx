import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test'
import { LanguageLitSettings } from './LanguageLitSettings'

const meta = {
  title: '海风团/Language Lit',
  id: 'language-lit',
  component: LanguageLitSettings,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof LanguageLitSettings>

export default meta
export const Settings: StoryObj<typeof meta> = { name: '设置面板' }

// Keep the public sample still until the visitor interacts with it.
export const Interaction: StoryObj<typeof meta> = {
  name: '设置交互检查',
  parameters: { throwPlayFunctionExceptions: true },
  play: async ({ canvasElement, step }) => {
    const body = within(canvasElement.ownerDocument.body)
    const popup = await body.findByRole('dialog', { name: '设置' })
    const panel = within(popup)
    await step('切换主题与阅读分区', async () => {
      await userEvent.click(panel.getByRole('radio', { name: '薄荷' }))
      await expect(document.documentElement).toHaveAttribute('data-theme', 'mint')
      await userEvent.click(panel.queryByRole('tab', { name: '阅读' }) ?? panel.getByRole('button', { name: '阅读' }))
      await expect(await panel.findByRole('region', { name: '试读' })).toBeVisible()
    })
    await step('滑杆保留焦点，方向键响应，文字换行不移动滑杆', async () => {
      const range = panel.getByRole('slider', { name: '字号' })
      const track = range.parentElement!
      range.focus()
      await expect(fireEvent.mouseDown(track, { button: 0 })).toBe(false)
      await userEvent.keyboard('{ArrowRight}')
      await expect(range).toHaveAttribute('aria-valuenow', '19')
      const y = track.getBoundingClientRect().y
      await userEvent.keyboard('{End}')
      await expect(range).toHaveAttribute('aria-valuenow', '28')
      await expect(track.getBoundingClientRect().y).toBeCloseTo(y, 0)
      await expect(range).toHaveFocus()
    })
    await step('还原设置并检查焦点返回', async () => {
      const count = panel.getByRole('switch', { name: '段尾显示评论数' })
      await userEvent.click(count)
      await expect(count).not.toBeChecked()
      await userEvent.click(panel.getByRole('button', { name: '恢复默认' }))
      await expect(count).toBeChecked()
      await expect(panel.getByRole('slider', { name: '字号' })).toHaveAttribute('aria-valuenow', '18')
      await expect(document.documentElement).toHaveAttribute('data-theme', 'sky')
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(popup).not.toBeInTheDocument())
      await expect(body.getByRole('button', { name: '打开设置' })).toHaveFocus()
    })
  },
}
