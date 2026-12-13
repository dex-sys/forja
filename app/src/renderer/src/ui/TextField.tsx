import { CircleAlert } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import {
  TextField as AriaTextField,
  FieldError,
  Group,
  Input,
  Label,
  Text,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';
import { cx, iconProps } from './cx';
import styles from './TextField.module.css';

export interface TextFieldProps
  extends Omit<AriaTextFieldProps, 'className' | 'style' | 'children'> {
  readonly label: string;
  /** Keeps the label for assistive technology only, for fields whose purpose is obvious. */
  readonly hideLabel?: boolean;
  readonly placeholder?: string | undefined;
  readonly description?: string | undefined;
  /**
   * Says what is wrong and how to fix it, shown with an icon while the field is invalid. Without
   * it, the messages from `validate` or the native constraints are shown.
   */
  readonly errorMessage?: string | undefined;
  /** Leading icon, such as a magnifier for a filter. */
  readonly icon?: ReactNode | undefined;
  /** Content after the input, inside the box, such as the key that focuses the field. */
  readonly trailing?: ReactNode | undefined;
  /** The input element, for a shortcut that focuses it. */
  readonly inputRef?: Ref<HTMLInputElement> | undefined;
}

export function TextField({
  label,
  hideLabel = false,
  placeholder,
  description,
  errorMessage,
  icon,
  trailing,
  inputRef,
  ...props
}: TextFieldProps) {
  return (
    <AriaTextField {...props} className={cx(styles.field)}>
      <Label className={hideLabel ? 'visually-hidden' : cx(styles.label)}>{label}</Label>
      {/* Invalid comes from the field itself (data-invalid on it), whatever made it invalid. */}
      <Group className={cx(styles.box)} isDisabled={props.isDisabled ?? false}>
        {icon}
        <Input
          ref={inputRef}
          className={cx(styles.input)}
          {...(placeholder === undefined ? {} : { placeholder })}
        />
        {trailing}
      </Group>
      {description && (
        <Text slot="description" className={cx(styles.hint)}>
          {description}
        </Text>
      )}
      <FieldError className={cx(styles.error)}>
        {({ validationErrors }) => (
          <>
            <CircleAlert {...iconProps} />
            {errorMessage ?? validationErrors.join(' ')}
          </>
        )}
      </FieldError>
    </AriaTextField>
  );
}

/** Class names of the field parts, for the specimen page. */
export const fieldClass = {
  field: cx(styles.field),
  label: cx(styles.label),
  box: cx(styles.box),
  input: cx(styles.input),
  hint: cx(styles.hint),
  error: cx(styles.error),
};
