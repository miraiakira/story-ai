'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Textarea } from '@ui-sdk/react/textarea';
import {
  MAX_SCENE_BODY_LENGTH,
  MAX_SCREENPLAY_SCENES,
  MAX_SOURCE_LENGTH,
  MAX_SOURCE_PARAGRAPHS,
  ScreenplayBodiesSchema,
  ScreenplayDraftSchema,
  ScreenplayPlanSchema,
  ScreenplayRequestSchema,
  ScreenplaySceneBodySchema,
  sourceParagraphs,
  type ScreenplayDraft,
} from '@storyforge/ai/screenplay-schemas';
import {
  createScreenplaySample,
  screenplaySample,
} from '@storyforge/ai/screenplay-sample';
import { api, errorMessage } from '../../components/api';
import { downloadText } from '../../components/download-text';
import { Button, CountedTextarea } from '../../components/ui/controls';
import { ScreenplayShot } from './screenplay-shot';

const storageKey = 'storyforge-screenplay-v1';
const emptyDraft: ScreenplayDraft = {
  title: '',
  source: '',
  direction: '',
  scenes: [],
};
const emptyScene = {
  title: '',
  heading: '',
  viewpoint: '',
  beats: '',
  paragraphNumbers: [],
  body: '',
};
const stop = () => () => {};
type Stage = 'plan' | 'script';
type Scene = ScreenplayDraft['scenes'][number];

function readDraft() {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storageKey);
    const draft = ScreenplayDraftSchema.safeParse(
      raw === null ? emptyDraft : JSON.parse(raw),
    );
    if (draft.success) return { raw, draft: draft.data, warning: '' };
  } catch {
    // The workspace still works in memory if storage is unavailable.
  }
  return { raw, draft: emptyDraft, warning: '无法读取浏览器草稿。' };
}

export function ScreenplayWorkspace({ demo }: { demo: boolean }) {
  const ready = useSyncExternalStore(
    stop,
    () => true,
    () => false,
  );
  return (
    <main className="screenplay">
      <header className="screenplay-top">
        <div className="screenplay-brand">
          <span className="screenplay-mark" aria-hidden="true">
            S
          </span>{' '}
          StoryForge
        </div>
        <Link href="/novels">小说创作工作台 ↗</Link>
      </header>
      <div className="screenplay-shell">
        <div className="screenplay-intro">
          <h1>小说改编工作台</h1>
          <p>对照原文确定每场戏的取舍，再写成可以围读的影视剧本。</p>
        </div>
        {ready ? <Editor demo={demo} /> : <p role="status">正在读取草稿…</p>}
      </div>
    </main>
  );
}

function Editor({ demo }: { demo: boolean }) {
  const [saved] = useState(readDraft);
  const [draft, setDraft] = useState(saved.draft);
  const lastSaved = useRef(saved.raw);
  const [storageWarning, setStorageWarning] = useState(saved.warning);
  const [stage, setStage] = useState<Stage>(
    saved.draft.scenes.some(({ body }) => body.trim()) ? 'script' : 'plan',
  );
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rewriteNote, setRewriteNote] = useState('');
  const [candidate, setCandidate] = useState('');
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);

  const { title, source, direction, scenes } = draft;
  const paragraphs = sourceParagraphs(source);
  const scene = scenes[selected];
  const hasPlan = scenes.length > 0;
  const written = scenes.filter(({ body }) => body.trim()).length;
  const isSample = source.trim() === screenplaySample.source;

  function save(next: ScreenplayDraft) {
    setDraft(next);
    try {
      if (localStorage.getItem(storageKey) !== lastSaved.current) {
        setStorageWarning(
          '另一页面已保存了新版本。当前修改留在此页，可先导出。',
        );
        return;
      }
      const raw = JSON.stringify(next);
      localStorage.setItem(storageKey, raw);
      lastSaved.current = raw;
      setStorageWarning('');
    } catch {
      setStorageWarning('当前浏览器无法保存草稿，请在离开前导出。');
    }
  }

  function selectScene(index: number) {
    setSelected(index);
    setCandidate('');
    setRewriteNote('');
    setError('');
    setNotice('');
  }

  function updateScene(patch: Partial<Scene>) {
    setNotice('');
    save({
      ...draft,
      scenes: scenes.map((item, index) =>
        index === selected ? { ...item, ...patch } : item,
      ),
    });
  }

  function loadSample(withScript = false) {
    if (
      (source.trim() || title.trim() || direction.trim()) &&
      !isSample &&
      !window.confirm('要用示例替换当前输入吗？')
    )
      return;
    save(
      withScript
        ? createScreenplaySample()
        : { ...screenplaySample, scenes: [] },
    );
    setStage(withScript ? 'script' : 'plan');
    selectScene(0);
  }

  function editSource() {
    if (!window.confirm('更换原文会清空当前分场和正文。要继续吗？')) return;
    save({ ...draft, scenes: [] });
    setStage('plan');
    selectScene(0);
  }

  function moveScene(offset: number) {
    const next = selected + offset;
    if (!scene || !scenes[next]) return;
    const reordered = [...scenes];
    reordered[selected] = reordered[next]!;
    reordered[next] = scene;
    save({ ...draft, scenes: reordered });
    selectScene(next);
  }

  function removeScene() {
    if (
      !scene ||
      (scene.body.trim() && !window.confirm('这一场已有正文。要删除整场吗？'))
    )
      return;
    const next = scenes.filter((_, index) => index !== selected);
    save({ ...draft, scenes: next });
    selectScene(Math.max(0, Math.min(selected, next.length - 1)));
  }

  async function generate(action: 'plan' | 'draft' | 'rewrite') {
    if (activeRequest.current) return;
    setError('');
    setNotice('');
    const result = ScreenplayRequestSchema.safeParse({
      title,
      source,
      direction,
      scenes,
      action,
      existingBodies: scenes.map(({ body }) => body),
      sceneIndex: selected,
      currentBody: scene?.body,
      note: rewriteNote,
    });
    if (!result.success) {
      if (!title.trim() || !source.trim())
        setError('请填写片段标题和小说原文。');
      else if (paragraphs.length > MAX_SOURCE_PARAGRAPHS)
        setError(`原文最多 ${MAX_SOURCE_PARAGRAPHS} 段，请缩小片段范围。`);
      else setError('请检查各场的标题、场头、视角、情节和至少一处原文引用。');
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(action);
    const options = {
      method: 'POST',
      body: JSON.stringify(result.data),
      signal: controller.signal,
    };
    try {
      if (result.data.action === 'plan') {
        const plan = await api(
          '/api/screenplay',
          ScreenplayPlanSchema,
          options,
        );
        controller.signal.throwIfAborted();
        save({
          ...draft,
          scenes: plan.scenes.map((item) => ({ ...item, body: '' })),
        });
        selectScene(0);
        setStage('plan');
        setNotice(`已生成 ${plan.scenes.length} 场分场提案。`);
      } else if (result.data.action === 'draft') {
        const output = await api(
          '/api/screenplay',
          ScreenplayBodiesSchema,
          options,
        );
        controller.signal.throwIfAborted();
        const bodies = new Map(
          output.scenes.map(({ number, body }) => [number, body]),
        );
        save({
          ...draft,
          scenes: scenes.map((item, index) => ({
            ...item,
            body: bodies.get(index + 1) ?? item.body,
          })),
        });
        setCandidate('');
        setStage('script');
        setNotice(`已写好 ${output.scenes.length} 场剧本。`);
      } else {
        const output = await api(
          '/api/screenplay',
          ScreenplaySceneBodySchema,
          options,
        );
        controller.signal.throwIfAborted();
        setCandidate(output.body);
        setNotice('重写稿已生成，可以对照后采用。');
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) setBusy('');
    }
  }

  function exportScript() {
    const base = title.trim() || '剧本';
    const filename = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
    const sections = scenes.map(
      ({ title, heading, body }, index) =>
        `第 ${index + 1} 场　${title.trim() || '未命名场次'}\n${heading.trim()}\n\n${body.trim() || '［本场待写］'}`,
    );
    const label =
      written === scenes.length ? '影视分场稿' : '影视分场稿（含待写场次）';
    downloadText(
      `${[base, label, ...sections].join('\n\n')}\n`,
      `${filename}-分场剧本.txt`,
    );
    setNotice('已下载当前剧本。');
  }

  return (
    <>
      <div className="screenplay-status" role="status">
        <span>{storageWarning || '草稿自动保存在此浏览器'}</span>
        {demo && <span>演示模式 · 自定义原文生成占位稿</span>}
      </div>
      <div className="screenplay-grid">
        <section
          className="screenplay-panel screenplay-source"
          aria-labelledby="screenplay-source-heading"
        >
          <div className="screenplay-panel-header">
            <h2 id="screenplay-source-heading">小说原文</h2>
            {hasPlan ? (
              <Button
                data-variant="text"
                data-size="small"
                disabled={!!busy}
                onClick={editSource}
              >
                更换原文
              </Button>
            ) : (
              <Button
                data-variant="text"
                data-size="small"
                disabled={!!busy}
                onClick={() => loadSample()}
              >
                载入示例
              </Button>
            )}
          </div>
          <div className="screenplay-fields">
            <label>
              片段标题
              <input
                data-slot="input"
                maxLength={100}
                placeholder="片段名称"
                value={title}
                disabled={!!busy}
                onChange={(event) =>
                  save({ ...draft, title: event.target.value })
                }
              />
            </label>
            {hasPlan ? (
              <div
                className="screenplay-source-list"
                aria-label="原文段落"
                tabIndex={0}
              >
                {paragraphs.map((paragraph, index) => (
                  <div
                    key={index}
                    id={`source-paragraph-${index + 1}`}
                    className="screenplay-paragraph"
                    data-selected={
                      scene?.paragraphNumbers.includes(index + 1) || undefined
                    }
                  >
                    <span>第 {index + 1} 段</span>
                    <p>{paragraph}</p>
                  </div>
                ))}
              </div>
            ) : (
              <label>
                原文内容
                <CountedTextarea
                  aria-label="原文内容"
                  rows={9}
                  maxLength={MAX_SOURCE_LENGTH}
                  placeholder="粘贴一段小说片段。每个非空行会单独编号，方便分场时回看。"
                  value={source}
                  disabled={!!busy}
                  onChange={(event) =>
                    save({ ...draft, source: event.target.value })
                  }
                />
              </label>
            )}
            {isSample && (
              <p className="screenplay-help">
                示例使用自写梗概。
                <a
                  href="https://zh.wikisource.org/zh-hant/西遊記百回詳注/27"
                  target="_blank"
                  rel="noreferrer"
                >
                  查看《西游记》第二十七回
                </a>
              </p>
            )}
            <label>
              改编方向 <span className="screenplay-help">选填</span>
              <Textarea
                rows={2}
                maxLength={500}
                placeholder="例如，观众先跟着唐僧，只看见悟空突然动手。"
                value={direction}
                disabled={!!busy}
                onChange={(event) =>
                  save({ ...draft, direction: event.target.value })
                }
              />
            </label>
            {!hasPlan && (
              <Button
                data-variant="primary"
                busy={busy === 'plan'}
                onClick={() => void generate('plan')}
              >
                {busy === 'plan' ? '正在生成分场…' : '生成分场提案'}
              </Button>
            )}
          </div>
        </section>

        <section
          className="screenplay-panel screenplay-editor"
          aria-label="剧本编辑区"
        >
          <div className="screenplay-panel-header screenplay-editor-header">
            <div className="screenplay-stages" aria-label="改编阶段">
              <Button
                data-variant="plain"
                aria-pressed={stage === 'plan'}
                disabled={!!busy}
                onClick={() => setStage('plan')}
              >
                分场提案
              </Button>
              <Button
                data-variant="plain"
                aria-pressed={stage === 'script'}
                disabled={!hasPlan || !!busy}
                onClick={() => setStage('script')}
              >
                剧本正文
              </Button>
            </div>
            {written > 0 && (
              <Button
                data-size="small"
                disabled={!!busy}
                onClick={exportScript}
              >
                导出 TXT
              </Button>
            )}
          </div>
          {error && (
            <p className="screenplay-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="screenplay-notice" role="status">
              {notice}
            </p>
          )}
          {!scene ? (
            <div className="screenplay-empty">
              <div className="screenplay-page-glyph" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <h2>从一个片段开始</h2>
              <p>
                添加原文或载入《三打白骨精》示例，生成后可以逐场检查引用和视角。
              </p>
              <Button disabled={!!busy} onClick={() => loadSample(true)}>
                打开《三打白骨精》样稿
              </Button>
            </div>
          ) : (
            <div className="screenplay-edit-content">
              <div className="screenplay-scene-bar">
                <nav className="screenplay-scene-nav" aria-label="场次">
                  {scenes.map((item, index) => (
                    <Button
                      data-size="small"
                      key={index}
                      disabled={!!busy}
                      aria-pressed={selected === index}
                      title={item.title}
                      onClick={() => selectScene(index)}
                    >
                      第 {index + 1} 场
                    </Button>
                  ))}
                </nav>
                {stage === 'plan' && (
                  <Button
                    data-variant="text"
                    data-size="small"
                    disabled={!!busy || scenes.length === MAX_SCREENPLAY_SCENES}
                    onClick={() => {
                      save({ ...draft, scenes: [...scenes, emptyScene] });
                      selectScene(scenes.length);
                    }}
                  >
                    ＋ 添加场次
                  </Button>
                )}
                {stage === 'script' && (
                  <span className="screenplay-help">
                    {written} / {scenes.length} 场已写
                  </span>
                )}
              </div>
              {stage === 'plan' ? (
                <div className="screenplay-fields screenplay-scene-fields">
                  <div className="screenplay-scene-titles">
                    <label>
                      场次标题
                      <input
                        data-slot="input"
                        maxLength={60}
                        value={scene.title}
                        disabled={!!busy}
                        onChange={(event) =>
                          updateScene({ title: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      场头
                      <input
                        data-slot="input"
                        maxLength={100}
                        placeholder="外景 · 地点 · 日"
                        value={scene.heading}
                        disabled={!!busy}
                        onChange={(event) =>
                          updateScene({ heading: event.target.value })
                        }
                      />
                    </label>
                  </div>
                  <label>
                    叙事视角
                    <Textarea
                      rows={2}
                      maxLength={120}
                      value={scene.viewpoint}
                      disabled={!!busy}
                      onChange={(event) =>
                        updateScene({ viewpoint: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    场内情节
                    <Textarea
                      rows={3}
                      maxLength={600}
                      value={scene.beats}
                      disabled={!!busy}
                      onChange={(event) =>
                        updateScene({ beats: event.target.value })
                      }
                    />
                  </label>
                  <details className="screenplay-references" key={selected}>
                    <summary>
                      原文引用 · {scene.paragraphNumbers.length} 段
                    </summary>
                    <div className="screenplay-reference-options">
                      {paragraphs.map((paragraph, index) => {
                        const number = index + 1;
                        const checked = scene.paragraphNumbers.includes(number);
                        return (
                          <label key={number}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!!busy}
                              onChange={() =>
                                updateScene({
                                  paragraphNumbers: checked
                                    ? scene.paragraphNumbers.filter(
                                        (item) => item !== number,
                                      )
                                    : [...scene.paragraphNumbers, number].sort(
                                        (a, b) => a - b,
                                      ),
                                })
                              }
                            />{' '}
                            <span>
                              第 {number} 段　{paragraph.slice(0, 60)}
                              {paragraph.length > 60 ? '…' : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                  <div className="screenplay-scene-actions">
                    <Button
                      data-size="small"
                      disabled={!!busy || selected === 0}
                      onClick={() => moveScene(-1)}
                    >
                      上移
                    </Button>
                    <Button
                      data-size="small"
                      disabled={!!busy || selected === scenes.length - 1}
                      onClick={() => moveScene(1)}
                    >
                      下移
                    </Button>
                    <Button
                      data-size="small"
                      data-variant="danger"
                      disabled={!!busy}
                      onClick={removeScene}
                    >
                      删除本场
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="screenplay-fields screenplay-scene-fields">
                  <div className="screenplay-script-heading">
                    <h2>
                      第 {selected + 1} 场　{scene.title}
                    </h2>
                    <p>{scene.heading}</p>
                  </div>
                  <ScreenplayShot
                    key={selected}
                    sceneNumber={selected + 1}
                    projectTitle={title}
                    heading={scene.heading}
                    beats={scene.beats}
                    body={scene.body}
                    viewpoint={scene.viewpoint}
                    sample={isSample && scene.title === '食篮'}
                    prompt={scene.shotPrompt}
                    disabled={!!busy}
                    onPrompt={(shotPrompt) => updateScene({ shotPrompt })}
                  />
                  <label>
                    剧本内容
                    <CountedTextarea
                      className="screenplay-script-text"
                      rows={13}
                      maxLength={MAX_SCENE_BODY_LENGTH}
                      value={scene.body}
                      disabled={!!busy}
                      placeholder="写下演员能做的动作和说出口的话。"
                      onChange={(event) =>
                        updateScene({ body: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    改写要求 <span className="screenplay-help">选填</span>
                    <Textarea
                      rows={2}
                      maxLength={500}
                      value={rewriteNote}
                      disabled={!!busy}
                      placeholder="例如，减少解释，让停顿和动作带出误解。"
                      onChange={(event) => setRewriteNote(event.target.value)}
                    />
                  </label>
                  <Button
                    data-size="small"
                    busy={busy === 'rewrite'}
                    disabled={!!busy && busy !== 'rewrite'}
                    onClick={() => void generate('rewrite')}
                  >
                    {busy === 'rewrite' ? '正在重写…' : '重写本场'}
                  </Button>
                  {candidate && (
                    <section
                      className="screenplay-candidate"
                      aria-label="重写预览"
                    >
                      <h3>重写预览</h3>
                      <p>{candidate}</p>
                      <div className="screenplay-scene-actions">
                        <Button
                          data-size="small"
                          data-variant="primary"
                          disabled={!!busy}
                          onClick={() => {
                            updateScene({ body: candidate });
                            setCandidate('');
                            setNotice('已采用本场重写稿。');
                          }}
                        >
                          采用重写稿
                        </Button>
                        <Button
                          data-size="small"
                          disabled={!!busy}
                          onClick={() => {
                            setCandidate('');
                            setNotice('');
                          }}
                        >
                          保留当前正文
                        </Button>
                      </div>
                    </section>
                  )}
                </div>
              )}
              {written < scenes.length && (
                <div className="screenplay-generate-bar">
                  <Button
                    data-variant="primary"
                    busy={busy === 'draft'}
                    disabled={!!busy && busy !== 'draft'}
                    onClick={() => void generate('draft')}
                  >
                    {busy === 'draft'
                      ? '正在生成剧本…'
                      : written
                        ? '生成待写场次'
                        : '确认分场并生成剧本'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
