import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Check } from 'lucide-react'
import { colorThemes, type ColorTheme } from '@/lib/color-themes'
import './color-theme-picker.css'

interface ColorThemePickerProps {
  value: ColorTheme
  onValueChange: (color: ColorTheme) => void
}

export function ColorThemePicker({ value, onValueChange }: ColorThemePickerProps) {
  return <RadioGroup<ColorTheme> data-reveal-list="option" className="palette-picker" aria-label="主题色" value={value} onValueChange={onValueChange}>
    {colorThemes.map(({ id, name }) => (
      <Radio.Root key={id} value={id} aria-label={name} className="palette-choice" data-swatch={id}>
        <span className="palette-sample" aria-hidden>
          <Check size={19} strokeWidth={3} />
        </span>
        {name}
      </Radio.Root>
    ))}
  </RadioGroup>
}
