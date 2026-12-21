import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { errorMessage } from '../services/api';
import { Avatar, COLORS } from './look';
import { Button, Modal, Problem } from './ui';

const asOption = (option) => (typeof option === 'object' ? option : { value: option, label: option });

/** One labelled field. Types: text, email, password, number, date, datetime-local, textarea, select, people, color, checkbox. */
export function Field({ field, form }) {
  const id = useId();
  const { register, formState: { errors } } = form;
  const error = errors[field.name]?.message;
  const rules = { required: field.required && (field.requiredMessage || `Enter ${field.label.toLowerCase()}.`), ...field.rules };
  const shared = { id, 'aria-invalid': Boolean(error), 'aria-describedby': error || field.hint ? `${id}-note` : undefined, ...register(field.name, rules) };
  if (field.type === 'checkbox') {
    return <label className="flex items-start gap-2 sm:col-span-2"><input type="checkbox" className="check" {...register(field.name)} /><span>{field.label}{field.hint && <span className="block text-sm text-muted">{field.hint}</span>}</span></label>;
  }
  if (field.type === 'color') {
    return (
      <fieldset className="sm:col-span-2"><legend className="mb-1.5 text-[15px] font-semibold">{field.label}</legend>
        <div className="flex flex-wrap gap-2">{COLORS.map(([value, name]) => <label key={value} className="relative size-12 cursor-pointer rounded-[14px] has-checked:shadow-[inset_0_0_0_4px_var(--c),inset_0_0_0_8px_#14162b] has-focus-visible:outline-3 has-focus-visible:outline-brand-dark" style={{ '--c': value, background: value }}><input type="radio" value={value} aria-label={name} title={name} className="absolute inset-0 size-full cursor-pointer opacity-0" {...register(field.name)} /></label>)}</div></fieldset>
    );
  }
  if (field.type === 'people') {
    return (
      <fieldset className="sm:col-span-2">
        <legend className="mb-1.5 text-[15px] font-semibold">{field.label}</legend>
        <div className="flex max-h-52 flex-wrap gap-1.5 overflow-y-auto p-0.5">
          {field.options.map((o) => (
            <label key={o.value} className="relative flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-canvas px-3 py-1 text-[15px] font-medium select-none has-checked:bg-ink has-checked:text-panel has-focus-visible:outline-3 has-focus-visible:outline-brand-dark">
              <input type="checkbox" className="sr-only" value={String(o.value)} {...register(field.name, rules)} />{field.faces && <Avatar name={o.label} size={30} plain />}{o.label}
            </label>
          ))}
          {!field.options.length && <span className="text-sm text-muted">{field.emptyText || 'Nobody to choose yet.'}</span>}
        </div>
        {error && <p id={`${id}-note`} className="mt-1 text-sm text-danger">{error}</p>}
      </fieldset>
    );
  }
  return (
    <div className={field.wide || field.type === 'textarea' ? 'sm:col-span-2' : ''}>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold">{field.label}{field.optional && <span className="font-normal text-muted"> (optional)</span>}</label>
      {field.type === 'textarea' && <textarea rows={field.rows || 3} className="input" {...shared} />}
      {field.type === 'select' && (
        <select className="input" {...shared}>
          {field.empty !== undefined && <option value="">{field.empty}</option>}
          {field.options.map(asOption).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
      {!['textarea', 'select'].includes(field.type) && <input type={field.type || 'text'} className="input" step={field.step} min={field.min} max={field.max} placeholder={field.placeholder} autoComplete={field.autoComplete} {...shared} />}
      {(error || field.hint) && <p id={`${id}-note`} className={`mt-1 text-sm ${error ? 'text-danger' : 'text-muted'}`}>{error || field.hint}</p>}
    </div>
  );
}

/** Turns form text into the types the API expects. Empty optional fields become null or are left out. */
export function toPayload(fields, values) {
  const result = {};
  for (const { name, type, number, nullable } of fields) {
    const value = values[name];
    if (type === 'people') result[name] = (value || []).map(Number);
    else if (type === 'checkbox') result[name] = Boolean(value);
    else if (value === '' || value === null || value === undefined) { if (nullable) result[name] = null; }
    else if (type === 'number' || number) result[name] = Number(value);
    else if (type === 'datetime-local') result[name] = new Date(value).toISOString();
    else result[name] = value;
  }
  return result;
}
const toForm = (fields, values = {}) => Object.fromEntries(fields.map(({ name, type }) =>
  [name, type === 'people' ? (values[name] || []).map(String) : type === 'checkbox' ? Boolean(values[name]) : values[name] ?? '']));

/** Form body used by dialogs and by the login pages. Shows server errors next to the right field. */
export function Form({ fields, values, onSubmit, submitLabel, onCancel, extra, grid = true }) {
  const form = useForm({ defaultValues: toForm(fields, values) });
  const [problem, setProblem] = useState(null);
  const submit = form.handleSubmit(async (data) => {
    setProblem(null);
    try {
      await onSubmit(toPayload(fields, data));
    } catch (error) {
      const details = error.response?.data?.fields || {};
      let matched = false;
      fields.forEach(({ name }) => { if (details[name]) { form.setError(name, { message: details[name] }); matched = true; } });
      if (!matched) setProblem(errorMessage(error));
    }
  });
  return (
    <form onSubmit={submit} noValidate>
      {extra?.(form)}
      {problem && <div className="mb-4"><Problem>{problem}</Problem></div>}
      <div className={`grid gap-4 ${grid ? 'sm:grid-cols-2' : ''}`}>{fields.map((field) => <Field key={field.name} field={field} form={form} />)}</div>
      <div className="mt-6 flex justify-end gap-2">
        {onCancel && <Button kind="quiet" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" busy={form.formState.isSubmitting} className={grid ? '' : 'w-full'}>{submitLabel}</Button>
      </div>
    </form>
  );
}

export default function FormDialog({ title, onClose, ...form }) {
  return <Modal title={title} onClose={onClose} wide={form.fields.length > 6}><Form {...form} onCancel={onClose} /></Modal>;
}
