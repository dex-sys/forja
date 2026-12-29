// "Install an APK…" (S5-09): which app, and in which device, before anything is done in it.
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import type { InstallState, InstallWork, PanelDevice } from '@shared/frida';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { NamedIn, OddName } from '../ui/OddName';
import { deviceLabels } from './frida-view';
import { deviceText, installProblem, installSaid } from './install-view';
import styles from './PatchDialog.module.css';

const s = strings.frida.install;
const NOTHING: InstallState = { looking: true, apk: null, problem: null, work: { state: 'off' } };
const act = window.forja.install.act;

interface InstallDialogProps {
  readonly devices: readonly PanelDevice[];
  readonly onClose: () => void;
  /** It is open there, and Frida can go into it. */
  readonly onOpen: (work: Extract<InstallWork, { state: 'open' }>) => void;
}

export function InstallDialog({ devices, onClose, onOpen }: InstallDialogProps) {
  const [{ looking, apk, problem, work }, setState] = useState(NOTHING);
  const [chosen, setChosen] = useState('');
  /** Of which device the user is being asked whether to uninstall it. */
  const [asking, setAsking] = useState<string | null>(null);
  const select = useId();
  const onState = useEffectEvent((state: InstallState) => {
    setState(state);
    if (state.work.state === 'open') onOpen(state.work);
  });
  useEffect(() => {
    const stop = window.forja.install.onState((state) => {
      onState(state);
    });
    void act({ do: 'look' });
    return () => {
      stop();
      void act({ do: 'close' });
    };
  }, []);

  const labels = deviceLabels(devices);
  const ready = devices.flatMap((d, i) => (d.link === 'ready' ? [{ ...d, label: labels[i] }] : []));
  const device = ready.find((d) => d.id === chosen);
  const busy = work.state === 'busy';
  // What happened in a device is not said of another.
  const here: InstallWork = 'device' in work && work.device !== chosen && !busy ? { state: 'off' } : work;
  const failed = here.state === 'failed' ? here : null;
  const installed = here.state === 'installed' || failed?.installed === true;
  const confirm = asking !== null && asking === device?.id && failed?.replace === true && !failed.removed;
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
            {s.title}
          </Heading>
          <div className={cx(styles.body)}>
            {apk && (
              <dl className={cx(styles.facts)}>
                {(
                  [
                    [s.app, apk.name],
                    [s.package, apk.id],
                    [s.version, apk.version],
                    [s.file, apk.file],
                  ] as const
                ).map(
                  ([name, value]) =>
                    value !== '' && (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>
                          <OddName text={value} />
                        </dd>
                      </div>
                    ),
                )}
              </dl>
            )}
            {!apk && !problem && !looking && <p>{s.none}</p>}
            {problem && <p className={cx(styles.wrong)}>{installProblem(problem.why, problem.detail)}</p>}
            {apk && !problem && (
              <>
                <div className={cx(styles.option)}>
                  <label htmlFor={select}>{s.device}</label>
                  <select
                    id={select}
                    className={cx(styles.select, styles.wide)}
                    value={device ? chosen : ''}
                    disabled={busy || ready.length === 0}
                    onChange={(e) => {
                      setChosen(e.target.value);
                      setAsking(null);
                    }}
                  >
                    {!device && <option value="">{ready.length === 0 ? s.noDevice : s.choose}</option>}
                    {ready.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  {device && <span className={cx(styles.muted)}>{s.serial(device.id)}</span>}
                </div>
                {!installed && !failed && <p className={cx(styles.muted)}>{s.about}</p>}
              </>
            )}
            {/* Always there, with its text changing: that is what is read out. */}
            <p role="status" className={cx(styles.said, failed && styles.wrong)}>
              {looking ? s.looking : installSaid(here)}
            </p>
            {failed && failed.detail !== '' && <code className={cx(styles.command)}>{failed.detail}</code>}
            {confirm && apk && (
              <div role="alert" className={cx(styles.option)}>
                <p>
                  <NamedIn
                    sentence={s.confirm(apk.name || apk.id, apk.id, deviceText(device))}
                    name={apk.name || apk.id}
                  />
                </p>
                <p className={cx(styles.wrong)}>{s.loses}</p>
              </div>
            )}
          </div>
          <div className={cx(styles.foot)}>
            {busy ? (
              // Another button once it can be pressed: only a new one takes the focus.
              <Button autoFocus key={work.step} isDisabled={work.step === 'uninstall'} onPress={() => void act({ do: 'cancel' })}>
                {s.cancel}
              </Button>
            ) : confirm ? (
              <>
                <Button
                  autoFocus
                  key="keep"
                  onPress={() => {
                    setAsking(null);
                  }}
                >
                  {s.keep}
                </Button>
                <Button
                  onPress={() => {
                    setAsking(null);
                    void act({ do: 'replace', device: device.id });
                  }}
                >
                  {s.uninstall}
                </Button>
              </>
            ) : (
              <>
                <Button autoFocus key="close" onPress={onClose}>
                  {s.close}
                </Button>
                {!looking && (
                  <Button variant={apk ?? problem ? 'default' : 'primary'} onPress={() => void act({ do: 'choose' })}>
                    {apk ? s.other : s.chooseFile}
                  </Button>
                )}
                {device && failed?.replace && !failed.removed && (
                  <Button
                    onPress={() => {
                      setAsking(device.id);
                    }}
                  >
                    {s.ask}
                  </Button>
                )}
                {apk && !problem && device && !installed && (
                  <Button
                    variant={failed ? 'default' : 'primary'}
                    onPress={() => void act({ do: 'install', device: device.id })}
                  >
                    {failed ? s.retry : s.install}
                  </Button>
                )}
                {device && installed && (
                  <Button variant="primary" onPress={() => void act({ do: 'open', device: device.id })}>
                    {s.open}
                  </Button>
                )}
              </>
            )}
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
