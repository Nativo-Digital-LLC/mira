import { Eye, EyeOff } from 'lucide-react';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { NativeSelect, NativeSelectOption } from './ui/native-select';
import { Switch } from './ui/switch';
import { Textarea } from './ui/textarea';

interface FieldProps {
  label: string;
  help?: ReactNode;
}

function Field({ id, label, help, className = '', children }: FieldProps & { id: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 space-y-2 ${className}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {help && <p id={`${id}-help`} className="text-muted-foreground">{help}</p>}
    </div>
  );
}

/** Links a control with its label and its help text. */
function useField(help: ReactNode) {
  const id = useId();
  return { id, 'aria-describedby': help ? `${id}-help` : undefined };
}

export function TextField({ label, help, className, ...props }: FieldProps & ComponentProps<'input'>) {
  const field = useField(help);
  return <Field id={field.id} label={label} help={help} className={className}><Input {...field} {...props} /></Field>;
}

export function PasswordField({ label, help, ...props }: FieldProps & ComponentProps<'input'>) {
  const field = useField(help);
  const [isVisible, setVisible] = useState(false);
  const Icon = isVisible ? EyeOff : Eye;
  return (
    <Field id={field.id} label={label} help={help}>
      <div className="relative">
        <Input {...field} {...props} type={isVisible ? 'text' : 'password'} className="pr-12" />
        <button
          type="button" aria-label={`Mostrar ${label.toLowerCase()}`} aria-pressed={isVisible} onClick={() => setVisible(!isVisible)}
          className="absolute top-0 right-0 flex size-11 items-center justify-center text-muted-foreground hover:text-foreground"
        >
          <Icon size={18} aria-hidden />
        </button>
      </div>
    </Field>
  );
}

interface SecretFieldProps extends FieldProps {
  name: string;
  /** True when the server already has a value, which it never sends back */
  isStored: boolean;
  isMultiline?: boolean;
  placeholder?: string;
}

/** Credential that is written but never read. Left alone it is not submitted, and the server keeps the stored one. */
export function SecretField({ label, help, name, isStored, isMultiline, placeholder }: SecretFieldProps) {
  const [value, setValue] = useState('');
  const [isRemoved, setRemoved] = useState(false);
  const isKept = isStored && !isRemoved && !value;
  const Control = isMultiline ? TextareaField : PasswordField;
  return (
    <div className="min-w-0">
      <Control
        label={label} name={isKept ? undefined : name} value={value} autoComplete="new-password" spellCheck={false}
        placeholder={isKept ? 'Guardada; escribe para reemplazarla' : placeholder} help={isRemoved && !value ? 'Se quitará al guardar.' : help}
        onChange={(event: { target: { value: string } }) => setValue(event.target.value)} {...(isMultiline ? { rows: 3, className: 'max-h-60 break-all' } : {})}
      />
      {isStored && !value && (
        <Button type="button" variant="link" className="px-0 text-foreground underline" onClick={() => setRemoved(!isRemoved)}>
          {isRemoved ? 'Conservar la guardada' : 'Quitar la guardada'}<span className="sr-only">: {label}</span>
        </Button>
      )}
    </div>
  );
}

export function TextareaField({ label, help, ...props }: FieldProps & ComponentProps<'textarea'>) {
  const field = useField(help);
  return <Field id={field.id} label={label} help={help}><Textarea {...field} {...props} /></Field>;
}

interface SelectFieldProps extends FieldProps, Omit<ComponentProps<'select'>, 'size'> {
  options: { value: string | number; label: string }[];
}

export function SelectField({ label, help, options, ...props }: SelectFieldProps) {
  const field = useField(help);
  return (
    <Field id={field.id} label={label} help={help}>
      <NativeSelect {...field} {...props}>
        {options.map(option => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
      </NativeSelect>
    </Field>
  );
}

export function SwitchField({ label, help, name, defaultChecked }: FieldProps & { name: string; defaultChecked: boolean }) {
  const field = useField(help);
  return (
    <div>
      <div className="flex min-h-11 items-center gap-3"><Switch {...field} name={name} defaultChecked={defaultChecked} /><Label htmlFor={field.id}>{label}</Label></div>
      {help && <p id={`${field.id}-help`} className="text-muted-foreground">{help}</p>}
    </div>
  );
}
