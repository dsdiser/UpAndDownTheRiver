import { Check, ChevronDown, ChevronUp, Play } from 'lucide-react';
import { useState } from 'react';
import styles from './NumberStepper.module.css';

interface NumberStepperProps {
  id: string;
  label: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  commitOnBlur?: boolean;
  confirm?: { label: string; onClick: () => void; submitted: boolean };
}

export default function NumberStepper({
  id, label, value, min, max, onChange, disabled, confirm, commitOnBlur,
}: NumberStepperProps) {
  const [editingEmptyValue, setEditingEmptyValue] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const currentValue = value ?? min;
  const changeValue = (next: number) => {
    setEditingEmptyValue(false);
    onChange(Math.max(min, Math.min(next, max)));
  };

  return (
    <div className={styles.controls}>
      <input
        id={id}
        type="number"
        className={styles.input}
        disabled={disabled}
        min={min}
        max={max}
        value={draft ?? (editingEmptyValue ? '' : value ?? '')}
        onChange={(event) => {
          if (commitOnBlur) {
            setDraft(event.target.value);
            return;
          }
          const next = event.target.valueAsNumber;
          if (Number.isNaN(next)) {
            setEditingEmptyValue(true);
            onChange(min);
          } else {
            changeValue(Math.trunc(next));
          }
        }}
        onBlur={() => {
          if (draft !== null && draft !== '') changeValue(Math.trunc(Number(draft)));
          setDraft(null);
          setEditingEmptyValue(false);
        }}
        onKeyDown={(event) => {
          if (commitOnBlur && event.key === 'Enter') event.currentTarget.blur();
        }}
        aria-label={label}
      />
      <div className={styles.stepper}>
        <button
          type="button"
          className={styles.stepButton}
          onClick={() => changeValue(currentValue + 1)}
          disabled={disabled || currentValue >= max}
          aria-label={`Increase ${label}`}
        >
          <ChevronUp aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.stepButton}
          onClick={() => changeValue(currentValue - 1)}
          disabled={disabled || currentValue <= min}
          aria-label={`Decrease ${label}`}
        >
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      {confirm && (
        <button
          type="button"
          className={styles.confirmButton}
          onClick={confirm.onClick}
          disabled={disabled || confirm.submitted || value === null}
          aria-label={confirm.label}
        >
          {confirm.submitted ? <Check aria-hidden="true" /> : <Play aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}
