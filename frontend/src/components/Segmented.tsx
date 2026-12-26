import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

/** One choice among a few, always visible. */
export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="max-w-full overflow-x-auto">
      <ToggleGroup type="single" variant="outline" aria-label={label} value={value} onValueChange={next => { if (next) onChange(next as T); }}>
        {options.map(option => <ToggleGroupItem key={option.value} value={option.value}>{option.label}</ToggleGroupItem>)}
      </ToggleGroup>
    </div>
  );
}
