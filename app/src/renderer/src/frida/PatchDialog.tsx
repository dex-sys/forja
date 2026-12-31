// "Patch the APK…" (S5-08): says what it needs and what comes out before it does anything.
import { useEffect, useId, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import type { PatchState, PatchWork } from '@shared/frida';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Progress } from '../ui/Progress';
import { Switch } from '../ui/Switch';
import { installsOf, problemText, stepText } from './patch-view';
import styles from './PatchDialog.module.css';

const s = strings.frida.patch;
const NOTHING: PatchState = { plan: null, work: { state: 'off' } };

interface PatchDialogProps {
  readonly arch: string | null;
  readonly onClose: () => void;
  readonly onInstall: () => void;
}

export function PatchDialog({ arch, onClose, onInstall }: PatchDialogProps) {
  const [{ plan, work }, setState] = useState(NOTHING);
  const [chosen, setChosen] = useState<string | null>(null);
  const [wait, setWait] = useState(false);
  const [certificates, setCertificates] = useState(false);
  const [together, setTogether] = useState(true);
  const processor = useId();
  const waitText = useId();
  const certificatesText = useId();
  const togetherText = useId();
  // The device it was opened for: another one that is connected meanwhile changes nothing.
  const [forArch] = useState(arch);
  useEffect(() => {
    const stop = window.forja.patch.onState(setState);
    void window.forja.patch.look(forArch);
    return () => {
      stop();
      void window.forja.patch.act({ do: 'cancel' });
    };
  }, [forArch]);

  const busy = work.state === 'busy';
  const abi = chosen ?? plan?.suggested ?? null;
  const choice = plan?.choices.find((c) => c.abi === abi);
  const can = plan !== null && plan.problem === null && plan.missing.length === 0;
  return (
    <ModalOverlay
      isOpen
      isKeyboardDismissDisabled={busy}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className={cx(styles.overlay)}
    >
      <Modal className={cx(styles.modal)}>
        <Dialog className={cx(styles.dialog)}>
          <Heading slot="title" className={cx(styles.title)}>
            {plan ? <OddName text={s.title(plan.name)} /> : s.open}
          </Heading>
          <div className={cx(styles.body)}>
            {work.state === 'done' ? (
              <Done file={work.file} />
            ) : (
              <>
                <p>{s.about}</p>
                {plan && plan.missing.length > 0 && (
                  <>
                    <p className={cx(styles.wrong)}>{s.missing(plan.missing.join(', '))}</p>
                    {installsOf(plan.missing).map((command) => (
                      <code key={command} className={cx(styles.command)}>
                        {command}
                      </code>
                    ))}
                  </>
                )}
                {plan?.problem && (
                  <p className={cx(styles.wrong)}>{problemText(plan.problem.why, plan.problem.detail)}</p>
                )}
                {can && choice && (
                  <>
                    <div className={cx(styles.row)}>
                      <label htmlFor={processor}>{s.processor}</label>
                      <select
                        id={processor}
                        className={cx(styles.select)}
                        value={choice.abi}
                        disabled={busy}
                        onChange={(e) => {
                          setChosen(e.target.value);
                        }}
                      >
                        {plan.choices.map((c) => (
                          <option key={c.abi}>{c.abi}</option>
                        ))}
                      </select>
                    </div>
                    <div className={cx(styles.option)}>
                      <span>{s.gadget}</span>
                      <p className={cx(styles.muted)}>
                        {choice.gadget
                          ? s.has(choice.gadget.version, choice.gadget.from === 'forja')
                          : choice.offer
                            ? s.offer(choice.offer.version, choice.offer.megabytes)
                            : s.needs}
                        {choice.gadget?.version === null &&
                          choice.offer &&
                          ` ${s.unknown(`${choice.offer.version.split('.')[0] ?? ''}.x`)}`}
                      </p>
                      {!busy && (
                        <div className={cx(styles.buttons)}>
                          {/* Also when nobody knows whether the one there is will do. */}
                          {!choice.gadget?.version && choice.offer && (
                            <Button
                              variant={choice.gadget ? 'default' : 'primary'}
                              onPress={() => void window.forja.patch.act({ do: 'download', abi: choice.abi })}
                            >
                              {strings.frida.server.download(choice.offer.megabytes)}
                            </Button>
                          )}
                          <Button onPress={() => void window.forja.patch.act({ do: 'choose', abi: choice.abi })}>
                            {choice.gadget ? strings.frida.server.chooseOther : strings.frida.server.choose}
                          </Button>
                        </div>
                      )}
                    </div>
                    <div className={cx(styles.row)}>
                      <div>
                        <span>{s.wait}</span>
                        <p id={waitText} className={cx(styles.muted)}>
                          {s.waitText}
                        </p>
                      </div>
                      <Switch label={s.wait} describedBy={waitText} isSelected={wait} isDisabled={busy} onChange={setWait} />
                    </div>
                    <div className={cx(styles.row)}>
                      <div>
                        <span>{s.certificates}</span>
                        <p id={certificatesText} className={cx(styles.muted)}>
                          {s.certificatesText}
                        </p>
                      </div>
                      <Switch
                        label={s.certificates}
                        describedBy={certificatesText}
                        isSelected={certificates}
                        isDisabled={busy}
                        onChange={setCertificates}
                      />
                    </div>
                    {plan.processes && (
                      <div className={cx(styles.row)}>
                        <div>
                          <span>{s.together}</span>
                          <p id={togetherText} className={cx(styles.muted)}>
                            {s.togetherText}
                          </p>
                        </div>
                        <Switch
                          label={s.together}
                          describedBy={togetherText}
                          isSelected={together}
                          isDisabled={busy}
                          onChange={setTogether}
                        />
                      </div>
                    )}
                    <div className={cx(styles.notes)}>
                      <span>{s.notes.title}</span>
                      <ul>
                        <li>{s.notes.signature}</li>
                        {!plan.internet && <li>{s.notes.internet}</li>}
                        <li>{s.notes.checks}</li>
                      </ul>
                    </div>
                  </>
                )}
              </>
            )}
            <Said work={work} looking={plan === null} />
          </div>
          {busy && work.whole !== null && (
            <div className={cx(styles.progress)}>
              <Progress label={work.step === 'download' ? s.downloaded : s.progress} value={work.whole} since={work.since} />
            </div>
          )}
          <div className={cx(styles.foot)}>
            {work.state === 'done' && (
              <Button onPress={() => void window.forja.patch.act({ do: 'show' })}>{s.show}</Button>
            )}
            {busy ? (
              <Button autoFocus key="cancel" onPress={() => void window.forja.patch.act({ do: 'cancel' })}>
                {s.cancel}
              </Button>
            ) : (
              <Button autoFocus key="close" onPress={onClose}>
                {s.close}
              </Button>
            )}
            {plan && !can && !busy && (
              <Button onPress={() => void window.forja.patch.look(forArch)}>{s.again}</Button>
            )}
            {work.state === 'done' && (
              <Button variant="primary" onPress={onInstall}>
                {s.install}
              </Button>
            )}
            {can && choice?.gadget && !busy && work.state !== 'done' && (
              <Button
                variant="primary"
                onPress={() =>
                  void window.forja.patch.act({ do: 'start', abi: choice.abi, wait, certificates, together: together && plan.processes })
                }
              >
                {s.start}
              </Button>
            )}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

function Done({ file }: { readonly file: string }) {
  return (
    <>
      <p>{s.done}</p>
      <code className={cx(styles.command)}>
        <OddName text={file} />
      </code>
      <p>{s.next}</p>
    </>
  );
}

/** Always there, with its text changing: that is what is read out. */
function Said({ work, looking }: { readonly work: PatchWork; readonly looking: boolean }) {
  const wrong = work.state === 'failed';
  const text = wrong
    ? problemText(work.why, work.detail)
    : work.state === 'busy'
      ? stepText(work)
      : looking
        ? s.looking
        : '';
  return (
    <>
      <p role="status" className={cx(styles.said, wrong && styles.wrong)}>
        {text}
      </p>
      {wrong && work.log !== '' && (
        <details className={cx(styles.log)}>
          <summary>{s.log}</summary>
          {/* It scrolls: the keyboard has to reach it. */}
          <pre tabIndex={0} role="region" aria-label={s.log}>
            {work.log}
          </pre>
        </details>
      )}
    </>
  );
}
