/* One working surface for consultation, change review, and execution results.
 * It displays service/execution results. It does not interpret requirement text.
 */
'use strict';

const KTReleaseView = (() => {
  const overviewReader = typeof KTWorkflowOverview !== 'undefined' ? KTWorkflowOverview : require('./release-workflow-overview.js').KTWorkflowOverview;
  const workspace = typeof KTReleaseWorkspace !== 'undefined' ? KTReleaseWorkspace : require('./release-workspace.js').KTReleaseWorkspace;
  const esc = (typeof KTReleaseUtils !== 'undefined' ? KTReleaseUtils : require('./release-utils.js').KTReleaseUtils).escapeHtml;
  const textOf = value => typeof value === 'string' ? value : value?.message || value?.title || value?.text || value?.description || value?.label || value?.name || '';
  const bodyOf = result => {
    const generated = result?.generated || result || {};
    return generated.strategy === 'EXTEND_EXISTING_JS' ? generated.body : generated.code;
  };
  const list = (rows, className = '') => rows?.length ? `<ul class="${className}">${rows.map(row => `<li>${esc(textOf(row))}</li>`).join('')}</ul>` : '';
  const platformsOf = artifact => [...new Set((artifact?.result?.artifactOutcome?.operations || []).map(op => op.targetPlatform))].map(p => p === 'desktop' ? 'PC' : p === 'mobile' ? 'モバイル' : '').filter(Boolean).join('・');
  const busy = new Set(['recovering', 'consulting', 'building', 'preparing', 'applying', 'rolling-back', 'checking-result']);
  const phaseText = { idle: '相談', consulting: '相談', proposal: '仮案の確認', building: '変更案の作成', preparing: '反映内容の確認', review: '変更内容の確認', incomplete: '作成途中', unchanged: '変更なし', blocked: '内容の確認', applying: '反映中', result: '反映結果', 'rollback-confirm': '戻す内容の確認', 'rolling-back': '元の状態へ戻しています', 'checking-result': '復元結果を確認しています。' };
  const stageOf = (phase, historical) => historical ? 'result' : ({
    proposal: 'proposal', consulting: 'working', building: 'working', preparing: 'working', applying: 'working', 'rolling-back': 'working', 'checking-result': 'working',
    review: 'review', result: 'result', incomplete: 'attention', blocked: 'attention', 'rollback-confirm': 'attention', unchanged: 'result'
  }[phase] || 'empty');
  const stageLabel = { proposal: ['01', '提案を相談する'], working: ['↻', '処理中'], review: ['02', '反映前の確認'], result: ['▤', '結果'], attention: ['!', '確認が必要です'], empty: ['○', 'ここに変更案を表示します'], explanation: ['≡', '説明を読む'], business: ['≡', '業務工程と相談'] };
  const activity = '<span class="ktr-activity" aria-hidden="true"><i></i><i></i><i></i></span>';
  const draftActions = new Set(['adopt', 'resume', 'apply', 'rollback', 'reprepare']);
  const draftPending = options => !!options.smalltalk?.getState().open || !!String(options.draft || '').trim() || !!options.sending;
  const draftNotice = options => `<p class="ktr-note" data-release-draft-note${draftPending(options) ? '' : ' hidden'}>${options.smalltalk?.getState().open ? '変更案の操作は、アプリの相談に戻ってから行ってください。' : '入力した内容を送信するか、消してから操作してください。'}</p>`;
  const button = (action, label, { primary = false, disabled = false, blockedByDraft = false, id = '', extra = '' } = {}) => `<button type="button" data-release-action="${action}"${id ? ` data-release-id="${esc(id)}"` : ''}${draftActions.has(action) ? ` data-release-base-disabled="${disabled}"` : ''} class="${primary ? 'ktr-primary' : 'ktr-secondary'}"${disabled || blockedByDraft ? ' disabled' : ''}${extra}>${esc(label)}</button>`;
  function entryButton(action, label, description, price, { disabled = false, title = '', note = '' } = {}) {
    const id = 'ktr-entry-' + ({ 'understand-business': 'business' }[action] || action);
    return `<button type="button" class="ktr-entry ktr-secondary" data-release-action="${action}" aria-labelledby="${id}-title" aria-describedby="${id}"${disabled ? ' disabled' : ''} title="${esc(title)}"><span class="ktr-entry-title" id="${id}-title">${esc(label)}</span><span class="ktr-entry-price">${esc(price)}</span><span class="ktr-entry-accessible" id="${id}">${esc(description)}。${esc(price)}。${esc(note)}</span></button>`;
  }
  function connectionOf(options) { try { return (typeof options.connection === 'function' ? options.connection() : options.connection) || {}; } catch (_) { return { connected: false, message: '接続の状態を確認できません。' }; } }
  const sharedCredits = usage => usage?.version === 3 || usage?.version === 4;
  const documentBlocked = conn => (conn.canDocument ?? conn.canCreate) === false;
  const resumeBlocked = conn => (conn.canResume ?? conn.canCreate) === false;
  function quotaNotice(conn, operation) {
    const bucket = operation === 'document' ? 'document' : operation === 'final' ? 'creation' : 'consultation';
    if (workspace.usageReserved(conn.usage, bucket)) return '処理中の分を確保しています。完了後に［接続を更新］で残数を確認してください。';
    if (conn.usage?.version === 4) {
      const needed = conn.usage.operationCosts?.[operation] ?? (operation === 'document' ? 2 : operation === 'final' ? 3 : 1);
      const remaining = conn.usage.credits?.remaining;
      return 'この操作には' + needed + 'クレジット必要です。' + (remaining == null ? '' : '残りは' + remaining + 'クレジットです。') + '［接続］で利用状況と更新日を確認できます。';
    }
    return '今月の' + (sharedCredits(conn.usage) ? 'クレジット' : (operation === 'document' || operation === 'final' ? '作成' : '相談') + '回数') + 'の上限です。［接続］で更新日を確認できます。';
  }
  function historyStatusHtml(options) {
    let status;
    try { status = typeof options.historyStatus === 'function' ? options.historyStatus() : options.historyStatus; }
    catch (_) { status = { state: 'unavailable', message: '保存の状態を確認できません。' }; }
    if (!status?.state) return '';
    const labels = { saving: '保存中…', saved: '保存済み', error: '保存できません', unavailable: '保存を利用できません', loading: '読み込み中…' };
    const label = labels[status.state];
    if (!label) return '';
    const detail = [label, status.completed ? '完了' : '', status.pinned ? '保護中' : ''].filter(Boolean).join('・');
    const failed = status.state === 'error' || status.state === 'unavailable';
    const historyMessages = { HISTORY_CONFLICT: '別のタブで保存内容が変わりました。手元の内容は残っています。ファイルに保存してから会話を開き直してください。', HISTORY_LIMIT: '保存容量が足りません。手元の内容は残っています。保存した会話を整理してください。' };
    const message = failed ? historyMessages[status.code] || '会話を保存できませんでした。保存した会話の状態を確認してください。' : detail;
    const indicator = '<span class="ktr-history-status" data-release-history-state="' + esc(status.state) + '" role="' + (failed ? 'alert' : 'status') + '">' + esc(detail) + '</span>';
    return failed ? '<details class="ktr-history-status-detail" data-release-panel="history-status"><summary>' + indicator + '</summary><div class="ktr-history-status-message"><p>' + esc(message) + '</p></div></details>' : '<span title="' + esc(message) + '">' + indicator + '</span>';
  }
  function usageHtml(value) {
    const usage = workspace.usageOf(value), count = n => n == null ? '未確認' : n + '回';
    if (!usage) return '<p class="ktr-note">利用状況は未確認です。［接続を更新］で確認できます。</p>';
    if(usage.giftCredits){
      const m=usage.monthlyCredits,g=usage.giftCredits,n=x=>x==null?'未確認':String(x);
      return '<p data-usage-plan>'+esc(workspace.usagePlanLabel(usage))+'</p>'+(usage.plan==='toolkit-welcome'?'': '<p data-usage-price>月額 '+n(usage.price?.monthlyJpy)+'円（税込）</p><p data-usage-monthly>月間クレジット：残り '+n(m?.remaining)+' / '+n(m?.limit)+'（利用済み '+n(m?.used)+'・確保中 '+n(m?.reserved)+'）</p><p>月間枠の更新：'+esc(workspace.usageResetText(usage))+'</p>')+'<p data-usage-gift>プレゼント分：残り '+n(g.remaining)+' / '+n(g.limit)+'（利用済み '+n(g.used)+'・確保中 '+n(g.reserved)+'）</p><p>プレゼント分はご本人が有効期限なしで使えます。初回の10クレジットは会員ごとに1回です。月間枠から先に使います。自動課金はありません。</p>';
    }
    const expired = workspace.usageExpired(usage), shared = sharedCredits(usage), creditCount = n => n == null ? '未確認' : String(n);
    const price = usage.version === 4 && Number.isSafeInteger(usage.price?.monthlyJpy) && usage.price.monthlyJpy >= 0 && usage.price.taxIncluded === true ? `<p data-usage-price>月額 ${usage.price.monthlyJpy.toLocaleString('ja-JP')}円（税込）</p>` : '';
    const rows = shared ? `<p data-usage-credits><strong>クレジット</strong> 残り ${expired ? '更新待ち' : creditCount(usage.credits?.remaining)} / 月 ${creditCount(usage.credits?.limit)}<small>（利用済み ${creditCount(usage.credits?.used)}・確保中 ${creditCount(usage.credits?.reserved)}）</small></p>` : usage.version === 2 ? ['consultation', 'creation'].map(key => {
      const b = usage.buckets[key];
      return `<p data-usage-bucket="${key}"><strong>${key === 'consultation' ? '相談' : '作成'}</strong> 残り ${expired ? '更新待ち' : count(b?.remaining)} / 月 ${count(b?.limit)}<small>（利用済み ${count(b?.used)}・確保中 ${count(b?.reserved)}）</small></p>`;
    }).join('') : `<p data-usage-legacy>AI利用 残り ${expired ? '更新待ち' : count(usage.remainingThisMonth)} / 月 ${count(usage.monthlyLimit)}（利用済み ${count(usage.usedThisMonth)}）</p>`;
    return `<p data-usage-plan>${esc(workspace.usagePlanLabel(usage))}</p>${price}<p class="ktr-note">${shared ? 'クレジット' : '回数'}は契約全体で共有します。</p>${rows}<p class="ktr-note" data-usage-reset>${shared ? '利用枠' : '回数'}の更新：${esc(workspace.usageResetText(usage))}${expired ? '。［接続を更新］で今月の利用状況を取得してください。' : ''}</p>`;
  }
  function usageDetailsHtml(value) {
    const usage = workspace.usageOf(value);
    if (usage?.version === 4) return '<p>相談・仮案の作成や修正は1回につき1クレジット、アプリ診断は1回につき3クレジット、資料の作成や修正は1回につき2クレジット、業務工程の整理は1回につき10クレジットです。業務工程の設定確認は無料です。</p><p>［この案で作成］は最終案一式で3クレジットです。設定変更だけの場合もJavaScriptを含む場合も同額で、JavaScriptの本数による追加消費はありません。</p><p>計画ができた時点で3クレジットが確定します（確認事項が残る計画も含みます）。同じ案のコード作成・自動修復・確認では追加消費しません。内容を変えて作り直す場合は別の作成です。1会話全体が定額という意味ではありません。</p><p>同じ案のコード作成は計画から30日以内、各JavaScriptで初回を含め3回までです。計画の確定後に通信が切れ、結果が届かなかった場合も消費済みになることがあります。計画から作り直す場合は別途3クレジットです。</p><p>閲覧・選択・コピー・保存・自動復旧・無料の設定比較・反映・元に戻す操作そのものは0クレジットです。残数には処理中の確保分も反映されています。</p>';
    if (usage?.version === 3) return '<p>相談・提案・アイディア、資料の作成・修正、変更計画、コード生成は、処理1件につき共通の1クレジットを使います。</p><p>［この案で作成］は計画1件と、その後のコード生成ごとに1件です。計画1件＋コード生成2件なら合計3クレジットです。必要な生成件数は計画後に決まるため、1クリックが必ず1クレジットという意味ではありません。</p><p>同じ処理内の自動修復・確認では追加消費しません。閲覧・コピー・保存・反映・元に戻す操作は0クレジットです。残数には処理中の確保分も反映されています。</p>';
    return '<p>通常の相談・変更の提案・アイディアは、送信1回につき相談1回です。資料の作成・修正は、送信1回につき作成1回です。</p><p>［この案で作成］では計画の作成に作成1回、その後のコード生成の要求ごとに作成1回を使います。コードの件数は計画を作った後に決まるため、全体の回数は事前には確定しません。サービス内部の修正・確認で回数は増えません。</p><p>コピー・保存・反映・元に戻す操作では回数を使いません。残数には処理中などの確保分も反映されています。</p>';
  }
  function factsHtml(messages) {
    return (messages || []).filter(m => m.role !== 'user' && Array.isArray(m.facts) && m.facts.length).map(m => `<details data-release-panel="facts-${esc(m.id)}"><summary>この返答の根拠</summary><ul>${m.facts.map((f, index) => `<li>${esc(f.text || f.statement || f.description || f.summary || f.title || '')}${f.value != null ? `<details data-release-panel="fact-value-${esc(m.id)}-${index}"><summary>設定の内容</summary><pre class="ktr-fact-value">${esc(typeof f.value === 'string' ? f.value : JSON.stringify(f.value, null, 2))}</pre></details>` : ''}</li>`).join('')}</ul><p class="ktr-note">この返答を作成したときの情報です。</p></details>`).join('');
  }

  const explanationFacts = (document, section) => {
    const ids = new Set(section.evidenceIds || []);
    return (document.facts || []).filter(fact => ids.has(fact.id));
  };
  function explanationEvidence(document, section, index) {
    const facts = explanationFacts(document, section);
    if (!facts.length) return '';
    return `<details data-release-panel="explanation-facts-${esc(document.id)}-${index}"><summary>この説明の根拠</summary><p class="ktr-note">説明作成時の設定です。現在の設定とは異なる場合があります。</p><ul>${facts.map((fact, at) => `<li><strong>${esc(fact.id)}</strong> ${esc(textOf(fact) || fact.statement || fact.summary || '')}${fact.value != null ? `<details data-release-panel="explanation-value-${esc(document.id)}-${index}-${at}"><summary>設定の内容</summary><pre class="ktr-fact-value">${esc(typeof fact.value === 'string' ? fact.value : JSON.stringify(fact.value, null, 2))}</pre></details>` : ''}</li>`).join('')}</ul></details>`;
  }
  const diagnosisPermissionScope = '対象者の所属と個人別の実効権限は未確認です。取得した権限設定だけでは、特定の人が実際に閲覧・編集・削除できるかは確定できません。';
  function explanationHtml(document) {
    if (document.kind === 'business-understanding') { const v = typeof KTBusinessView !== 'undefined' ? KTBusinessView : require('./release-business-view.js').KTBusinessView; return '<article class="ktr-section ktr-explanation"><h2>' + esc(document.title) + '</h2><div class="ktr-actions">' + button('copy-explanation', '本文をコピー', { id: document.id }) + button('download-explanation', 'Markdownで保存', { id: document.id }) + '</div>' + (document.sourceScope && document.businessUnderstanding ? button('business-start','この結果を使って相談する',{id:document.id}) : '') + (document.snapshot ? '<p class="ktr-note ktr-business-provenance">' + esc(v.source(document.snapshot)) + '</p>' : '') + v.outputHtml(document.businessUnderstanding, document.snapshot, ruleId=>document.sourceScope ? button('business-start',document.businessUnderstanding?.schemaVersion==='business-workflow-1'?'この工程について相談する':'このルールについて相談する',{id:document.id,extra:' data-business-rule="'+esc(ruleId)+'"'}) : '') + '<details class="ktr-business-inventory" data-release-panel="business-inventory-' + esc(document.id) + '"><summary>設定の取得状態・根拠一覧（' + (document.snapshot?.evidence?.length || 0) + '件）</summary>' + v.inventoryHtml(document.snapshot) + '</details></article>'; }
    return `<article class="ktr-section ktr-explanation" data-release-explanation="${esc(document.id)}"><h2>${esc(document.title || 'アプリの説明')}</h2><div class="ktr-actions">${button('copy-explanation', '本文をコピー', { id: document.id })}${button('download-explanation', 'Markdownで保存', { id: document.id })}</div>${document.sourceScope ? button('business-start','この資料を参考に相談する',{id:document.id}) : ''}${document.diagnosisSource ? `<p class="ktr-note">動作テスト環境・アプリ ${esc(document.diagnosisSource.appId)}・設定の版 ${esc(document.diagnosisSource.revision ?? "不明")}（${esc(document.diagnosisSource.loadedAt ?? "取得時刻不明")}）の診断です。手元の未登録編集や実際の画面の動作は含みません。${esc(diagnosisPermissionScope)} 選んだ項目は相談欄に入り、送信するまでAIを呼びません。</p>` : ""}${(document.sections || []).map((section, index) => {
      const table = section.table;
      const tableHtml = table?.columns?.length ? `<div class="ktr-table-scroll" tabindex="0" role="region" aria-label="${esc(section.heading || '説明の表')}"><table><thead><tr>${table.columns.map(column => `<th scope="col">${esc(column)}</th>`).join('')}</tr></thead><tbody>${(table.rows || []).map(row => `<tr>${table.columns.map((_, at) => `<td>${esc(row[at])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '';
      return `<section class="ktr-explanation-section">${section.heading ? `<h3>${esc(section.heading)}</h3>` : ''}${(section.paragraphs || []).map(paragraph => `<p>${esc(paragraph)}</p>`).join('')}${list(section.items || [])}${tableHtml}${explanationEvidence(document, section, index)}${document.diagnosisSource && section.evidenceIds?.length ? button("consult-diagnosis", "改善を相談する", { id: document.id, extra: ` data-release-section="${index}"` }) : ""}</section>`;
    }).join('')}${document.unknowns?.length ? `<section class="ktr-explanation-unknowns"><h3>確認できていないこと</h3>${list(document.unknowns)}</section>` : ''}</article>`;
  }
  // Export structured display content as Markdown; do not ask AI to rewrite it.
  const markdownText = value => String(value ?? '').replace(/[\\`*_{}\[\]()#+.!|<>-]/g, ch => '\\' + ch);
  function explanationMarkdown(document) {
    if (document?.kind === 'business-understanding') return (typeof KTBusinessView !== 'undefined' ? KTBusinessView : require('./release-business-view.js').KTBusinessView).markdown(document);
    if (!document) return '';
    const lines = ['# ' + markdownText(document.title || 'アプリの説明').replace(/\r?\n/g, ' '), ''];
    if (document.diagnosisSource) lines.push('動作テスト環境・アプリ ' + markdownText(document.diagnosisSource.appId) + '・設定の版 ' + markdownText(document.diagnosisSource.revision ?? '不明') + '（' + markdownText(document.diagnosisSource.loadedAt ?? '取得時刻不明') + '）の診断。実際の動作と手元の未登録編集は未確認です。', '', diagnosisPermissionScope, '');
    for (const section of document.sections || []) {
      if (section.heading) lines.push('## ' + markdownText(section.heading).replace(/\r?\n/g, ' '), '');
      for (const paragraph of section.paragraphs || []) lines.push(markdownText(paragraph), '');
      for (const item of section.items || []) lines.push('- ' + markdownText(item).replace(/\r?\n/g, '\n  '));
      if (section.items?.length) lines.push('');
      const table = section.table, cell = value => markdownText(value).replace(/\r?\n/g, '<br>');
      if (table?.columns?.length) {
        lines.push('| ' + table.columns.map(cell).join(' | ') + ' |', '| ' + table.columns.map(() => '---').join(' | ') + ' |');
        for (const row of table.rows || []) lines.push('| ' + table.columns.map((_, at) => cell(row[at])).join(' | ') + ' |');
        lines.push('');
      }
      const facts = explanationFacts(document, section);
      if (facts.length) {
        lines.push('### 根拠（説明作成時の設定）', '');
        for (const fact of facts) {
          lines.push('- ' + markdownText(fact.id) + '：' + markdownText(textOf(fact) || fact.statement || fact.summary || '').replace(/\r?\n/g, '\n  '));

        }
        lines.push('');
      }
    }
    if (document.unknowns?.length) lines.push('## 確認できていないこと', '', ...document.unknowns.map(item => '- ' + markdownText(item).replace(/\r?\n/g, '\n  ')), '');
    return lines.join('\n').trimEnd() + '\n';
  }
  // A selected diagnosis is a draft, not a document export or adopted requirements.
  // Keep its structured content; old evidence IDs belong only to the original diagnosis.
  function diagnosisExcerpt(document, section) {
    const table = section.table;
    return [section.heading, ...(section.paragraphs || []), ...(section.items || []),
      ...(table?.columns?.length ? [table.columns.join(' / '), ...(table.rows || []).map(row => table.columns.map((_, i) => row[i] ?? '').join(' / '))] : []),
      ...(document.unknowns?.length ? ['確認できていないこと', ...document.unknowns] : [])]
      .filter(Boolean).join('\n\n');
  }
  function explanationNavigation(state, explanation, historical) {
    const documents = state.explanations || [], latest = documents.at(-1);
    if (!latest) return '';
    const disabled = busy.has(state.phase);
    return `<div class="ktr-document-navigation"><nav class="ktr-document-tabs" aria-label="表示する内容">${button('show-explanation', '説明', { id: explanation?.id || latest.id, disabled, extra: ` aria-pressed="${!!explanation && !historical}"` })}${button('show-changes', state.businessContext ? '工程・相談' : '変更案', { disabled, extra: ` aria-pressed="${!explanation && !historical}"` })}</nav>${documents.length > 1 ? `<details data-release-panel="explanation-history"><summary>これまでの説明</summary><ul>${documents.map((document, index) => `<li>${button('show-explanation', `${index + 1}. ${document.title || 'アプリの説明'}`, { id: document.id, disabled, extra: ` aria-current="${document.id === explanation?.id ? 'true' : 'false'}"` })}</li>`).join('')}</ul></details>` : ''}</div>`;
  }

  function businessContextReference(state, disabled) {
    const h = state.businessContext, source = h.sourceScope || {};
    const document = (state.explanations || []).find(item => item.id === h.analysisId);
    const title = document?.title || h.referenceDocument?.title || h.analysisId;
    const workflow = h.analysis?.schemaVersion === 'business-workflow-1';
    const rules = Array.isArray(h.analysis?.rules) ? h.analysis.rules : [];
    const selected = rules.find(rule => rule?.ruleId === h.selection?.ruleId);
    const scope = h.selection?.type === 'rule' ? (workflow ? '選択工程：' : '選択ルール：') + h.selection.ruleId + (selected?.stageName ? ' ' + selected.stageName : '') : workflow ? '全工程' : '資料全体';
    const provenance = (source.environment === 'production' ? '運用環境' : source.environment === 'preview' ? '動作テスト環境' : '環境未確認') + '・アプリ ' + (source.appId ?? '未確認') + '・設定の版 ' + (source.revision ?? '未確認');
    return '<aside class="ktr-note ktr-business-context-reference"><p>相談の参照元：' + esc(title) + '（' + esc(provenance + ' / ' + scope) + '）。表示資料を開くだけでは、相談の参照元は切り替わりません。</p>' + (state.businessInvalid ? '<p role="alert">相談の参照元は未確認のため、相談できません。元資料と保存内容を確認して参照元を選び直してください。</p>' : '') + (state.businessReviewRequired ? '<p role="alert">採用時の前提を再確認するまで、案の再開・反映を止めています。</p>' : '') + button('show-changes', '工程・相談へ戻る', { disabled }) + '</aside>';
  }

  const consultationLabel = target => target.type === 'field'
    ? (target.name === target.id ? target.id : target.name + '（' + target.id + '）') + ' / フィールド'
    : target.type === 'event' ? target.id + ' / イベント'
    : target.name + '（' + (target.target === 'mobile' ? 'モバイル' : 'PC') + '）';
  function historyHtml(messages) {
    if (!messages?.length) return '<p class="ktr-empty-chat">変更したいことや、アプリについて知りたいことを教えてください。</p>';
    return `<ol class="ktr-messages">${messages.map(m => `<li class="ktr-message ${m.role === 'user' ? 'ktr-user' : ''}"><span class="ktr-speaker">${m.role === 'user' ? 'あなた' : 'AI'}</span>${m.consultationTarget ? `<span class="ktr-note"> / ${esc(consultationLabel(m.consultationTarget))}</span>` : ''}<p>${esc(m.text)}</p>${m.role !== 'user' ? factsHtml([m]) : ''}</li>`).join('')}</ol>`;
  }
  const proposalFeedbackPending = state => !state.businessContext && state.phase === 'proposal' && workspace.hasProposalFeedback(state);
  const composerPurpose = state => proposalFeedbackPending(state) ? 'consultation' : state.requestPurpose;
  function composerHint(state, options, conn) {
    const document = composerPurpose(state) === 'document', blocked = document ? documentBlocked(conn) : conn.canConsult === false;
    return options.historical ? '過去の反映記録を表示中です。現在の作業に戻ると入力できます。' : blocked ? quotaNotice(conn, document ? 'document' : 'consultation') : (sharedCredits(conn.usage) ? '送信ごとに' + (conn.usage?.version === 4 && document ? 2 : 1) + 'クレジット' : document ? '送信ごとに作成1回' : '送信ごとに相談1回') + '・Enterで送信';
  }
  function composer(state, options = {}) {
    const conn = connectionOf(options), disabled = !!state.responseRecovery || busy.has(state.phase) || conn.connected === false || conn.available === false || !!options.historical || !!options.switching;
    const document = composerPurpose(state) === 'document', ideation = composerPurpose(state) === 'ideation', feedback = proposalFeedbackPending(state);
    const quotaBlocked = document ? documentBlocked(conn) : conn.canConsult === false;
    const purpose = document || ideation ? `<div class="ktr-request-purpose"><span class="ktr-note">${document ? '資料の修正を相談中です。変更案はそのまま残ります。' : '検討用のアイディアです。変更案にはまだ取り込んでいません。'}</span>${button('focus-consultation', '変更を相談する', { disabled })}</div>` : '';
    return `<form class="ktr-composer" data-release-form="consult" data-release-purpose="${esc(composerPurpose(state) || 'consultation')}">${purpose}${state.businessContext ? '<p class="ktr-note">'+esc(state.businessMode==='improve'?'変更したいことを入力して送信してください。選択済みの希望もまとめて相談します。':'工程を見ながら、知りたいことを相談できます。確認事項への回答は必要なものだけ記録できます。')+'</p>' : ''}<label for="kt-release-input">${state.businessContext && state.businessMode==='understand' ? '工程について知りたいこと' : '変更したいこと、質問、修正内容'}</label>${state.consultationTarget ? `<div class="ktr-consult-target"><span>相談の対象：${esc(consultationLabel(state.consultationTarget))}</span>${button('clear-consultation-target', '対象を外す', { disabled })}<small>${state.consultationTarget.type === 'FILE' ? '送信時に取得する登録済みコードを使います。手元の編集は送信しません。' : '送信時に動作テスト環境の設定・登録済みコードと依存関係を取得し直します。手元の編集は送信しません。'}</small></div>` : ''}<textarea id="kt-release-input" rows="2" placeholder="${state.businessContext && state.businessMode==='understand' ? '例：申請後、誰が何を入力し、誰へ通知されますか。' : document ? '例：引継ぎ資料にまとめて。説明を短くするなど、資料の修正も依頼できます。' : ideation ? '例：このアプリの入力を楽にする工夫をいくつか考えて。' : '例：このアプリの仕組みを教えて。変更したいことも相談できます。'}"${disabled ? ' disabled' : ''}>${esc(options.draft || '')}</textarea><div class="ktr-compose-actions"><span class="ktr-note">${composerHint(state, options, conn)}</span>${button('send', feedback ? 'まとめて送信' : '送信', { primary: true, disabled: disabled || quotaBlocked })}</div></form>`;
  }
  function unresolvedRelatedRecordDraft(proposal, facts, unanswered = []) {
    const evidence = facts?.find(fact => fact.kind === 'incoming-lookup')?.value;
    if (!Array.isArray(evidence?.candidates)) return null;
    const candidates = [...new Map(evidence.candidates.filter(candidate => candidate?.appName && candidate.local?.code && candidate.remote?.code)
      .map(candidate => [JSON.stringify([candidate.appId || candidate.appName, candidate.local.code, candidate.remote.code]), candidate])).values()];
    const names = field => [...new Set([field.label, field.code].filter(Boolean))];
    const coversPair = (line, candidate) => {
      if (!/照合|一致/.test(line)) return false;
      // Require the draft to name which field belongs to the reference app.
      // A list of the three names alone could describe the reverse relationship.
      const unquoted = line.replace(/[「」『』]/g, '');
      return names(candidate.remote).some(remote => {
        const source = candidate.appName + 'の' + remote;
        return unquoted.includes(source) && names(candidate.local).some(local => unquoted.replace(source, '').includes(local));
      });
    };
    const lines = [...(proposal.approach?.standard || []),
      ...(proposal.behaviors || []).filter(item => item.origin !== 'suggestion').map(item => item.text)];
    const asksAboutPair = unanswered.some(item => /照合|照会|一致|紐[づ付]|ひも[づ付]|参照先|表示元|取得元|対象アプリ|どの.*アプリ/.test(`${item.label || ''} ${item.question || ''}`));
    // Only suppress the notice when the proposal spells out a single evidenced
    // combination in a statement, with no remaining question about that choice.
    const concreteLines = lines.filter(line => typeof line === 'string' &&
      !/候補|未確定|未確認|不明|要確認|いずれか|または|どの|どちら|変更前|これまで|削除|撤回|見送/.test(line));
    if (!asksAboutPair && candidates.filter(candidate => concreteLines.some(line => coversPair(line, candidate))).length === 1) return null;
    const labels = [...new Set(candidates.map(candidate =>
      `「${candidate.appName}」の参照。現在のアプリの「${candidate.local.label || candidate.local.code}」と参照先の「${candidate.remote.label || candidate.remote.code}」を照合。`))];
    return { candidates: labels.slice(0, 3), more: labels.length > 3 || !!evidence.partial };
  }
  function proposalHtml(state, options) {
    const p = options.proposal || state.proposal || {}, answered = new Map((state.answers || []).filter(a => a.answer).map(a => [a.id, a.answer]));
    const unanswered = (p.decisions || []).filter(q => !q.answer && !answered.has(q.id));
    const pending = unanswered.filter(q => q.blocking);
    const behaviors = (p.behaviors || []).filter(b => b.origin !== 'suggestion'), suggestions = (p.behaviors || []).filter(b => b.origin === 'suggestion');
    const latest = (state.messages || []).filter(m => m.role !== 'user').at(-1);
    const proposalMessage = state.messages?.findLast(m => m.role === 'assistant' && m.proposalVersion != null && m.proposalVersion === state.version) ||
      state.messages?.findLast(m => m.role === 'assistant' && m.proposalVersion == null && !m.explanationId &&
        (!m.requestPurpose || m.requestPurpose === 'consultation') && m.facts?.some(fact => fact.kind === 'incoming-lookup'));
    const related = unresolvedRelatedRecordDraft(p, proposalMessage?.facts, unanswered);
    const conn = connectionOf(options), selected = new Set(state.selectedSuggestionIds || []);
    const suggestionEditable = !options.readOnly && !options.sending && !state.responseRecovery && state.phase === 'proposal';
    const suggestionRef = ` data-release-task="${esc(state.taskId)}" data-release-version="${esc(state.version)}"`;
    if (!workspace.hasPlanScope(p) && !suggestions.length && !p.decisions?.length && !p.cannot?.length && !p.assumptions?.length && !related) {
      return `<section class="ktr-section"><h2>作成する変更はありません</h2><p>${esc(latest?.text || '')}</p></section>`;
    }
    return `<section class="ktr-section"><h2>${options.readOnly ? '参照中の案' : '仮案を確認してください'}</h2>${behaviors.length ? `<ul>${behaviors.map(b => `<li>${b.origin === 'ai' ? '<strong data-release-required-support>実現に必要な補足：</strong>' : ''}${esc(textOf(b))}</li>`).join('')}</ul>` : !suggestions.length && latest?.text ? `<p class="ktr-lead">${esc(latest.text)}</p>` : ''}
      ${suggestions.length ? `<section data-release-panel="suggestions"><h3>任意の改善提案</h3><p class="ktr-note">選ばなくても基本案は進められます。チェックするだけでは、案の更新やAIの呼び出しは行いません。</p><div class="ktr-suggestion-choices">${suggestions.map(item => `<label class="ktr-suggestion-choice"><input type="checkbox" data-release-suggestion="${esc(item.id)}"${suggestionRef}${selected.has(item.id) ? ' checked' : ''}${!suggestionEditable ? ' disabled' : ''}><span>${esc(textOf(item))}</span></label>`).join('')}</div></section>` : ''}
      ${p.approach?.js?.length ? `<section aria-label="JavaScriptの変更方針"><h3>JavaScriptの変更方針</h3>${list(p.approach.js)}</section>` : ''}
      ${related ? `<section class="ktr-explanation-unknowns"><h3>未確定の事項</h3><p>関連レコード一覧で使う参照先アプリと両側の照合項目の組を確認できていません。参照先アプリ名と、照合する両方の項目を相談欄で指定できます。</p>${related.candidates.length ? '<p>確認できた候補</p>' + list(related.candidates) : ''}${related.more ? '<p>ほかにも候補がある可能性があります。</p>' : ''}</section>` : ''}
      ${p.assumptions?.length ? `<h3>この案の前提</h3>${list(p.assumptions)}` : ''}${p.cannot?.length ? `<h3>この案の制約</h3>${list(p.cannot)}` : ''}
      ${unanswered.map(q => {
        const question = q.question || q.label || q.text || '確認したいこと';
        const saved = state.decisionDrafts?.[q.id], answer = saved?.question === question ? saved.answer : '';
        return `<div class="ktr-question"><h3>${esc(question)}</h3>${!options.readOnly ? `${q.options?.length ? `<div class="ktr-actions">${q.options.map(o => button('answer', textOf(o), { disabled: !suggestionEditable, id:q.id, extra: suggestionRef + ` data-release-answer="${esc(textOf(o))}" aria-pressed="${answer === textOf(o)}"` })).join('')}</div>` : ''}<textarea data-release-decision="${esc(q.id)}"${suggestionRef} aria-label="${esc(question)}への回答" placeholder="選択するか、希望する内容を入力" rows="2"${!suggestionEditable ? ' disabled' : ''}>${esc(answer)}</textarea>` : ''}</div>`;
      }).join('')}
      ${!options.readOnly && (suggestions.length || unanswered.length) ? '<p class="ktr-note">回答・選んだ改善提案・相談欄の文章は、最後に［送信］でまとめて送れます。選択や入力だけではAIを呼びません。</p>' : ''}
      ${state.answers?.length ? `<h3>決めたこと</h3>${list(state.answers.map(a => ({ text: [a.label, a.answer].filter(Boolean).join('：') })))}` : ''}
      ${!options.readOnly && state.proposalPending ? `<p class="ktr-note">送信した内容を案に反映できていません。${['BUDGET_EXCEEDED', 'MONTHLY_LIMIT_EXCEEDED'].includes(state.error?.code) ? '利用状況を確認し、利用可能になってから相談内容をもう一度送信してください。' : '相談内容をもう一度送信し、更新された案を確認してください。'}</p>` : ''}
      ${options.readOnly ? '<p class="ktr-note">処理中のため、この案の採用や反映はできません。</p>' : `<div class="ktr-actions">${button('adopt', 'この案で作成', { primary: true, disabled: !workspace.hasPlanScope(p) || !!state.responseRecovery || !!state.proposalPending || workspace.hasProposalFeedback(state) || pending.length > 0 || conn.connected === false || conn.available === false || conn.canPlan === false || conn.canCreate === false, blockedByDraft: draftPending(options) })}</div>${draftNotice(options)}<p class="ktr-note">${conn.usage?.version === 4 ? (conn.canCreate === false ? quotaNotice(conn, 'final') : '最終案の作成は3クレジットです。JavaScriptの本数による追加消費はありません。') : conn.usage?.version === 3 ? '必要なクレジットは計画の内容で変わります。［接続］で数え方を確認できます。' : '計画の作成に作成1回、その後のコード生成の要求ごとに作成1回を使います。全体の回数は計画の内容で変わります。'}この操作では、kintoneの設定やJavaScriptは変更しません。</p>`}</section>`;
  }
  function codeHtml(state) {
    const artifacts = (state.artifacts || []).filter(a => typeof bodyOf(a.result) === 'string');
    if (!artifacts.length) return '';
    return `<details data-release-panel="code"><summary>JavaScriptを見る</summary>${artifacts.map(a => {
      const r = a.result, body = bodyOf(r), targetFile = r.generated?.targetFile || r.targetFile || 'customization.js';
      return `<article class="ktr-code"><h3>${esc(a.title || 'JavaScript')}</h3>${platformsOf(a) ? `<p class="ktr-note">${platformsOf(a)}</p>` : ''}<div class="ktr-actions">${button('copy-code', 'コードをコピー', { id: a.customizationId })}${button('download-code', 'ファイルで保存', { id: a.customizationId })}</div><pre><code>${esc(body)}</code></pre><p class="ktr-note">ファイル名: ${esc(targetFile)}</p></article>`;
    }).join('')}</details>`;
  }
  function verificationHtml(state) {
    // Generation diagnostics remain in saved data, not a verification banner.
    const artifacts = (state.artifacts || []).filter(a => !['ready', 'unverified'].includes(a.result?.artifactOutcome?.state));
    if (!artifacts.length) return '';
    const labels = { ready: '検証が完了しました。', incomplete: '作成が終わっていません', unverified: '必要な検証を完了できません', failed: '検証で不一致がありました' };
    return `<details data-release-panel="verification"><summary>確かめたこと</summary>${artifacts.map(a => {
      const outcome = a.result?.artifactOutcome;
      return `<h3>${esc(a.title || 'JavaScript')}</h3><p>${esc(outcome ? outcome.state === 'ready' ? labels.ready : labels[outcome.state] || '結果を確認できません' : '作成が終わっていません')}</p>${a.error && (state.phase !== 'incomplete' || !state.plan) ? `<p>${esc(publicErrorMessage(a.error))}</p>` : ''}`;
    }).join('')}<p>kintoneの実際の画面での動作は、反映後に確かめます。</p></details>`;
  }
  function changesHtml(changes) {
    if (!changes?.length) return '';
    return `<ul class="ktr-changes">${changes.map((change, index) => {
      if (typeof change === 'string') return `<li>${esc(change)}</li>`;
      const title = textOf(change);
      if (change.kind === 'javascript') {
        const platform = { desktop: 'PC用', mobile: 'モバイル用' }[change.target];
        const operation = { ADD_FILE: '追加します', REPLACE_FILE: '置き換えます' }[change.operation] || '登録します';
        const detail = [platform, change.file ? `「${change.file}」を${operation}。` : 'JavaScriptを登録します。'].filter(Boolean).join('の');
        return `<li><strong>${esc(title)}</strong><p class="ktr-note">${esc(detail)}</p></li>`;
      }
      const values = [['変更前', change.before], ['変更後', change.after]].filter(([, value]) => value != null);
      return `<li><strong>${esc(title)}</strong>${change.placementDescription ? `<p class="ktr-note">${esc(change.placementDescription)}</p>` : ''}${change.description && change.description !== title ? `<p>${esc(change.description)}</p>` : ''}${values.length || change.technicalSummary ? `<details data-release-panel="change-${esc(change.id || index)}"><summary>設定の詳細（技術者向け）</summary>${change.technicalSummary ? `<p>${esc(change.technicalSummary)}</p>` : ''}${values.map(([label, value]) => `<h4>${label}</h4><pre class="ktr-setting-values">${esc(JSON.stringify(value, null, 2))}</pre>`).join('')}</details>` : ''}</li>`;
    }).join('')}</ul>`;
  }
  function planQuestionsHtml(state) {
    const plan = state.plan;
    return '<section class="ktr-section"><h2>仮案を確認してください</h2>' + list(plan.steps) +
      '<h3>反映前に決めること</h3>' + plan.questions.map((q, index) => {
        const question = typeof q === 'string' ? q : q.question || textOf(q);
        return '<article class="ktr-question"><h4>' + esc(question) + '</h4>' +
          (q.impact ? '<p>' + esc(q.impact) + '</p>' : '') +
          (q.options || []).map((choice, choiceIndex) => button('plan-choice', choice, { id: index + '-' + choiceIndex })).join('') +
          '</article>';
      }).join('') + '<p>候補を選ぶか相談欄に回答を入力し、送信してください。回答をもとに変更案を作り直し、反映前に確認できます。</p></section>';
  }
  function approvalRulesHtml(plan) {
    const modes = { ONE: '候補から作業者を一人選ぶ', ANY: '候補の誰か一人が操作すると次へ進む', ALL: '候補全員が操作すると次へ進む' };
    const rules = (plan?.steps || []).filter(s => (s.actionType === 'ADD_PROCESS_STATUS' ||
      (s.actionType === 'UPDATE_PROCESS' && s.spec?.changeKind === 'ASSIGNEE')) &&
      s.spec?.assignees?.length && Object.hasOwn(modes, s.spec.assigneeType));
    return rules.length ? '<h3>反映する承認ルール</h3>' + list(rules.map(s => (s.spec.name || s.title) + '：' + modes[s.spec.assigneeType])) : '';
  }
  function reviewHtml(state, options) {
    const prep = state.prepared || {};
    const confirmationSteps = confirmationStepsHtml(state);
    return `<section class="ktr-section"><h2>今回反映する内容</h2>${changesHtml(prep.changes || [])}
      ${prep.unchanged?.length ? `<h3>変更しない内容</h3>${list(prep.unchanged.map(item => ({ text: [item.title, item.message].filter(Boolean).join('：') })))}` : ''}
      ${state.adopted?.assumptions?.length ? `<h3>この案の前提</h3>${list(state.adopted.assumptions)}` : ''}
      ${state.adopted?.cannot?.length ? `<h3>この案の制約</h3>${list(state.adopted.cannot)}` : ''}
      ${confirmationSteps}${confirmationSteps ? adoptedSettingsHtml(state, false) : ''}${approvalRulesHtml(state.plan)}${provisionalsHtml(state.plan?.provisionals)}${noticesHtml(state)}
      ${prep.confirmations?.length ? `<div class="ktr-confirmations"><h3>反映前に確認してください</h3>${list(prep.confirmations)}</div>` : ''}
      <p>反映先は動作テスト環境です。運用環境は変更しません。</p>
      ${(state.artifacts || []).length ? '<p class="ktr-note">JavaScriptは作成済みです。コードと変更内容を確認して反映してください。</p>' : ''}
      <div class="ktr-actions">${button('apply', '動作テスト環境に反映', { primary: true, disabled: !prep.ok, blockedByDraft: draftPending(options) })}</div>${draftNotice(options)}</section>`;
  }
  function confirmationStepsHtml(state) {
    const steps = (state.plan?.steps || []).filter(step => step.actionType === 'REQUIRE_CONFIRMATION');
    if (!steps.length) return '';
    const notes = steps.flatMap(step => [step.title, step.details, step.proposal?.summary, ...(step.proposal?.details || [])]);
    return '<h3>手動で設定・確認する内容</h3>' + list([...new Set(notes.filter(value => typeof value === 'string' && value.trim()))]);
  }
  function adoptedSettingsHtml(state, includeNotes = true) {
    const p = state.adopted;
    const notes = [...(p?.behaviors || []), ...(p?.approach?.standard || []), ...(includeNotes ? [...(p?.assumptions || []), ...(p?.cannot || [])] : [])];
    const rows = [...new Set(notes.map(row => row?.text || textOf(row)).filter(Boolean))];
    return rows.length ? '<h3>採用した設定内容</h3>' + list(rows) : '';
  }
  function noWritesHtml(state) {
    const steps = confirmationStepsHtml(state);
    return `<section class="ktr-section"><h2>${steps ? '手動での設定・確認が残っています' : '自動で反映する変更はありません'}</h2>${steps}${adoptedSettingsHtml(state)}<div class="ktr-actions">${button('new-task', '別の変更を相談する', { primary: true })}</div></section>`;
  }
  function provisionalsHtml(rows) {
    const choices = (rows || []).filter(row => row && typeof row.choice === 'string' && row.choice.trim());
    return choices.length ? `<section><h3>計画で決めたこと</h3><p class="ktr-note">変更案を作る際にAIが決めた内容です。変更したい点は、反映前に相談してください。</p><ul>${choices.map((row, index) => `<li><span>${esc(row.choice)}</span>${row.reason ? `<p class="ktr-note">${esc(row.reason)}</p>` : ''}${row.changeHint ? `<details data-release-panel="plan-choice-${index}"><summary>変更したいとき</summary><p>${esc(row.changeHint)}</p></details>` : ''}</li>`).join('')}</ul></section>` : '';
  }
  // Display the service's existing explanation fields. These do not create blockers
  // or additional approval steps; only identical strings are deduplicated.
  function noticesHtml(state) {
    const seen = new Set((state.adopted?.cannot || []).concat(state.adopted?.assumptions || []).map(textOf));
    const unknowns = [...new Set((state.plan?.unknowns || []).map(textOf).filter(text => text && !seen.has(text)))];
    for (const text of unknowns) seen.add(text);
    const notes = new Map(), customizations = state.plan?.customizations || [], readSummaries = [];
    const platformOf = c => (c.platform || []).map(p => ({ desktop: 'PC', mobile: 'モバイル' }[p] || p)).join('・');
    for (const c of customizations) {
      const a = (state.artifacts || []).find(item => item.customizationId === c.customizationId);
      const g = a?.result?.generated || a?.result || {};
      if(Array.isArray(c.readPlan?.sources) && c.readPlan.sources.length){
        const names=c.readPlan.sources.filter(s=>s && Array.isArray(s.fields)).map(s=>'アプリ '+s.app+'（'+s.fields.map(f=>f?.code).filter(Boolean).join('、')+'）');
        const check=(a?.result?.verification || g.verification)?.readCheck;
        const summary=check?.state==='passed'?'合成データで取得と計算が一致（'+check.checks.length+'件）':check?.message;
        readSummaries.push('<li>'+esc(names.join(' / '))+(summary?'<p>'+esc(summary)+'</p>':'')+'</li>');
      }
      const platform = platformOf(c), sharedPlatform = customizations.filter(other => platformOf(other) === platform).length > 1;
      const source = [platform, sharedPlatform || !platform ? g.targetFile || c.requirement : ''].filter(Boolean).join('：') || 'JavaScript';
      for (const text of [...(c.risks || []), ...(g.assumptions || []), ...(g.warnings || [])].map(textOf).filter(text => text && !seen.has(text))) {
        if (!notes.has(text)) notes.set(text, new Set());
        notes.get(text).add(source);
      }
    }
    // Impact descriptions also contain change summaries. Keep their original text
    // available without repeating it as a warning or interpreting its meaning.
    const impact = (state.plan?.impact || []).map(item => typeof item === 'string' ? item : item.description || item.message || '').filter(Boolean);
    return `${readSummaries.length ? `<section><h3>取得するアプリと項目</h3><ul>${readSummaries.join('')}</ul></section>` : ''}${unknowns.length ? `<section class="ktr-explanation-unknowns"><h3>確認できていないこと</h3>${list(unknowns)}</section>` : ''}${notes.size ? `<section><h3>前提と注意点</h3><ul>${[...notes].map(([text, sources]) => `<li><span>${esc(text)}</span><p class="ktr-note">説明元：${esc([...sources].join('／'))}</p></li>`).join('')}</ul></section>` : ''}${impact.length ? `<details data-release-panel="plan-explanation"><summary>計画の説明を見る</summary>${list(impact)}</details>` : ''}`;
  }
  function declineHtml(artifacts) {
    return artifacts.filter(a => a.result?.error?.detail).map(a => {
      const detail = a.result.error.detail;
      const texts = [detail.summary, detail.reason, ...(detail.warnings || []), ...(detail.coverage || []).map(row => row.note)].map(textOf).filter(Boolean);
      return texts.length ? `<section><h3>作成できなかった理由（AIの説明）</h3>${list([...new Set(texts)])}</section>` : '';
    }).join('');
  }
  const reprepareHtml = options => `<div class="ktr-actions">${button('reprepare', '最新の設定で確認し直す', { primary: true, blockedByDraft: draftPending(options) })}</div>${draftNotice(options)}<p class="ktr-note">AIは呼び出さず、現在の変更案を確認し直します。kintoneへの反映は行いません。</p>`;
  const creationMessages = {
    incomplete: { title: '作成途中です', label: '作成途中', help: '残りを作成してから、全体を確認します。', action: '残りを作成' },
    interrupted: { title: '作成を完了できませんでした', label: '作成未完了', help: '接続などの原因を確認してから、未完了の内容を作成し直せます。', action: '未完了の内容を作成し直す' },
    failed: { title: '検証で不一致がありました', label: '検証不一致', help: '作成したコードの検証に通りませんでした。理由を確認し、相談で内容を修正するか、未完了の内容を作成し直してください。', action: '未完了の内容を作成し直す' },
    unverified: { title: '作成した内容', label: '作成結果', action: '残りの内容を作成する', help: '生成したコードと変更内容を確認できます。' },
    declined: { title: '作成できない内容があります', label: '作成できません', help: 'AIが作成しなかった理由を確認し、変更したい内容を相談欄から伝えてください。' },
    reserved: { title: '処理中の分を確保しています', label: '利用枠を確保中', help: '完了後に［接続を更新］で残数を確認してください。', action: '未完了の作成を再開' },
    limit: { title: 'AIの利用上限に達しました', label: '利用上限', help: '接続画面で利用状況を確認してください。利用可能になったら、未完了の内容だけ作成を再開できます。', action: '未完了の作成を再開' }
  };
  function creationMessage(state) {
    if (workspace.canReprepare(state)) return { title: '反映内容の確認が必要です', label: '反映内容の確認' };
    if (!state.plan) return { title: '計画を作成できませんでした', label: '計画未完了' };
    return creationMessages[workspace.creationStateOf(state).kind];
  }
  function incompleteHtml(state, options) {
    if (workspace.canReprepare(state)) return `<section class="ktr-section"><h2>反映内容の確認が必要です</h2><p>作成した変更案は残っています。現在の設定で反映できるか確認してください。</p>${reprepareHtml(options)}</section>`;
    if (!state.plan) return `<section class="ktr-section"><h2>計画を作成できませんでした</h2><p>この案の作成は完了していません。${workspace.creationStateOf(state).kind === 'reserved' ? '処理が終わったら［接続を更新］で残数を確認してください。' : state.error?.code === 'MONTHLY_LIMIT_EXCEEDED' ? '利用枠の更新日を［接続］で確認してください。' : '相談で内容を修正するか、もう一度作成してください。'}</p><div class="ktr-actions">${button('adopt', 'もう一度作成', { primary: true, disabled: !!state.responseRecovery || !state.proposal || connectionOf(options).canCreate === false, blockedByDraft: draftPending(options) })}</div>${draftNotice(options)}</section>`;
    const artifacts = state.artifacts || [], all = state.plan?.customizations || [];
    const finished = artifacts.filter(a => a.result?.artifactOutcome?.state === 'ready' || (a.result?.artifactOutcome?.state === 'unverified' && bodyOf(a.result)?.trim()));
    const unfinished = all.filter(c => !finished.some(a => a.customizationId === c.customizationId));
    const recovery = workspace.creationStateOf(state), wording = creationMessages[recovery.kind];
    const generated = artifacts.filter(a => typeof bodyOf(a.result) === 'string' && bodyOf(a.result).trim());
    const reasons = artifacts.filter(a => !['ready', 'unverified'].includes(a.result?.artifactOutcome?.state) || !bodyOf(a.result)?.trim()).map(a => ({ message: a.error ? publicErrorMessage(a.error) : a.result && !bodyOf(a.result)?.trim() ? 'コードを受け取れていないため、反映できません。' : '作成が終わっていません。' }));
    return `<section class="ktr-section"><h2>${wording.title}</h2><p>${generated.length ? 'JavaScriptは作成済みです。' : '現在の案は残っています。'}${wording.help}</p>${generated.length ? `<h3>生成したJavaScript</h3>${list(generated.map(a => ({ title: a.result?.generated?.summary || a.result?.summary || a.title || a.customizationId })))}<p class="ktr-note">コードは下の「JavaScriptを見る」で確認・コピー・保存できます。会話にも保存されます。</p>` : ''}${finished.length ? `<h3>作成済みの内容</h3>${list(finished)}` : ''}${unfinished.length ? `<h3>作成が残っている内容</h3>${list(unfinished.map(c => ({ title: c.requirement || c.customizationId })))}` : ''}${list(reasons, 'ktr-reasons')}${declineHtml(artifacts)}${noticesHtml(state)}${recovery.canResume ? `<div class="ktr-actions">${['limit', 'reserved'].includes(recovery.kind) ? button('connect', '利用状況を確認する') : ''}${button('resume', wording.action, { primary: true, disabled: !!state.responseRecovery || resumeBlocked(connectionOf(options)), blockedByDraft: draftPending(options) })}</div>${draftNotice(options)}` : ['limit', 'reserved'].includes(recovery.kind) ? `<div class="ktr-actions">${button('connect', '利用状況を確認する', { primary: true })}</div>` : `<div class="ktr-actions">${button('focus-consultation', '内容について相談する', { primary: true })}</div>`}</section>`;
  }
  function runHtml(run, options = {}, historical = false) {
    if (!run) return '<p>反映の記録はありません。</p>';
    const result = run.rollback || run.result || {}, status = result.status || run.status;
    const title = run.rollback ? status === 'complete' ? '反映前の状態に戻しました' : '元に戻した結果を確認してください' : ({ complete: '動作テスト環境に反映しました', partial: '一部だけ反映しました', failed: '反映できませんでした', unknown: '反映の結果を確認できません', running: '反映しています' }[status] || '反映結果');
    const recoveryLimited = (run.result?.settings?.steps || []).some(s =>
      (['APPLIED', 'VERIFIED', 'VERIFY_FAILED'].includes(s.status) || s.partial) &&
      run.prepared?.settings?.steps?.find(p => p.stepId === s.stepId)?.prepared?.irreversible);
    const canRestore = (!run.archived || run.historyRollback || run.viewRollback) && run.status !== 'unknown' && !!run.result?.written && run.result?.retryable !== false && run.rollback?.retryable !== false && !['complete', 'unknown'].includes(run.rollback?.status) && !recoveryLimited;
    const changes = run.prepared?.changes || [], platforms = new Set(changes.map(change => change.targetPlatform || (change.kind === 'javascript' ? change.target : null)).filter(Boolean));
    const checkDesktop = platforms.has('desktop') || changes.some(change => change.kind === 'setting' || (!change.kind && !change.targetPlatform));
    const checkMobile = platforms.has('mobile');
    const rows = Array.isArray(result.rows) ? result.rows : [...(Array.isArray(result.settings) ? result.settings : []), ...(Array.isArray(result.files) ? result.files : [])];
    return `<section class="ktr-section"><h2>${esc(title)}</h2>${result.message ? `<p class="ktr-lead">${esc(result.message)}</p>` : ''}
      ${run.archived ? '<p class="ktr-note">' + (canRestore ? '保存した反映結果です。元に戻す前に現在の動作テスト環境を確認します。' : '保存した反映結果です。現在の状態や、元に戻せることを保証するものではありません。') + '</p>' : ''}${list(result.reasons || [], 'ktr-reasons')}
      ${status === 'complete' && !run.rollback ? list(run.prepared?.changes || []) : ''}
      ${status !== 'complete' && rows.length ? `<h3>処理ごとの結果</h3>${list(rows.map(row => ({ message: [row.title || row.label || row.stepId || row.targetFile || row.name || '変更', row.message || ({ applied: '反映済み', verified: '確認済み', complete: '完了', failed: '未完了', skipped: '未実施', unknown: '結果を確認できません', PENDING: '未実施', APPLIED: '反映済み', FAILED: '未完了', VERIFIED: '確認済み' }[row.status] || '')].filter(Boolean).join('：') })))}` : ''}
      ${!run.rollback && status === 'complete' && checkDesktop ? '<p>PCの動作は、動作テスト環境を開いて確認してください。</p>' : ''}
      ${!run.rollback && status === 'complete' && checkMobile ? '<p>モバイルの動作は、動作テスト環境では確認できません。モバイル画面での確認は別途必要です。</p>' : ''}
      ${recoveryLimited ? '<p>フィールドの削除・選択肢の変更を含むため、この反映は、この画面から自動では元に戻せません。保管したデータと現在の設定を確認してください。</p>' : ''}
      ${status === 'unknown' ? `<p>${run.rollback ? 'もう一度戻す前に、現在の状態を確認してください。' : '同じ変更をもう一度反映せず、現在の設定を確認してください。'}</p>` : ''}
      <div class="ktr-actions">${historical ? button('current', '現在の作業に戻る', { primary: true }) : `${status === 'complete' && !run.rollback && checkDesktop && typeof options.onOpenPreview === 'function' ? button('preview', '動作テスト環境を開く', { primary: true }) : ''}${button('new-task', '別の変更を相談する')}`}${!run.archived && !run.rollback && status === 'unknown' ? button('recheck-apply', '反映結果を確認する', { primary: true, id: run.id, disabled: !!options.operationBusy }) : ''}${!run.archived && run.rollback?.status === 'unknown' ? button('recheck-rollback', '復元結果を確認する', { primary: true, id: run.id, disabled: !!options.operationBusy }) : ''}${canRestore ? button('request-rollback', 'この反映の変更を戻す', { id: run.id, disabled: !!options.operationBusy }) : ''}</div></section>`;
  }
  function rollbackHtml(state, options) {
    const rollback = state.rollback || {}, run = (state.runs || []).find(r => r.id === rollback.runId), prep = rollback.prepared || {};
    if (run?.archived && !run.historyRollback && !run.viewRollback) return runHtml(run, options);
    return `<section class="ktr-section"><h2>この反映の変更を戻します</h2><p>対象は動作テスト環境の次の変更です。運用環境は変更しません。</p>${list(prep.changes || run?.prepared?.changes || [])}${prep.restoredChanges?.length ? `<h3>すでに戻した変更</h3>${list(prep.restoredChanges)}<p class="ktr-note">これらは今回の復元に含めません。</p>` : ''}${list(prep.reasons || [], 'ktr-reasons')}${prep.confirmations?.length ? `<div class="ktr-confirmations"><h3>戻す前に確認してください</h3>${list(prep.confirmations)}</div>` : ''}<div class="ktr-actions">${button('rollback', '反映前の状態に戻す', { primary: true, disabled: !prep.ok, blockedByDraft: draftPending(options), id: rollback.runId })}${button('cancel-rollback', '戻さずに閉じる')}</div>${draftNotice(options)}</section>`;
  }
  // Error payloads are for control/recovery only. Never render provider details.
  function publicErrorMessage(error) {
    const messages = {
      MONTHLY_LIMIT_EXCEEDED: '利用できる回数・クレジットが不足しています。［接続］で残数と更新日を確認してください。',
      BUDGET_EXCEEDED: 'この操作を開始できませんでした。［接続］で利用状況を確認してください。案は更新していません。',
      TIMEOUT: '回答を受け取るまでに時間がかかっています。時間をおいてお試しください。',
      NETWORK_ERROR: '返答を受信できませんでした。接続状態を確認してください。',
      TRANSPORT_ERROR: '返答を受信できませんでした。接続状態を確認してください。',
      MODEL_OUTPUT_INVALID: '回答を完成できませんでした。送信した内容は会話に残っています。',
      GENERATION_INCOMPLETE: 'コードの作成を完了できませんでした。作成済みの内容を確認し、残りの作成を再開してください。',
      CONTEXT_TOO_LARGE: 'この内容で回答を作成できませんでした。相談する内容を確認してください。',
      PAYLOAD_TOO_LARGE: 'この内容で回答を作成できませんでした。相談する内容を確認してください。',
      BASE_UNAVAILABLE: 'アプリの設定を取得できませんでした。接続状態とアプリの権限を確認してください。',
      BASE_CHANGED: 'アプリの設定が変わりました。最新の設定で変更案を確認し直してください。',
      VERIFICATION_CONTEXT_CHANGED: 'アプリの設定が変わりました。最新の設定で変更案を確認し直してください。',
      APPROVAL_CHANGED: '確認した内容と現在の設定が一致しません。変更案を確認し直してください。',
      CONSULTATION_ENVIRONMENT: '相談の対象と開いているアプリが一致しません。対象アプリを確認してください。',
      PLAN_QUESTION: '変更案の作成に必要な確認があります。相談欄で回答してください。',
      CANCELLED: '処理を中断しました。送信した内容は会話に残っています。',
      BUSINESS_CHANGE_REQUIRED: '相談する変更希望を選んでください。',
      BUSINESS_SOURCE_CHANGED: '分析時点から設定が変わりました。現在の設定を確認してから相談してください。',
      BUSINESS_REVIEW_REQUIRED: '運用の前提が変わりました。変更希望を整理して相談してください。',
      RESULT_RECOVERY_REQUIRED: '前の回答を取り直すか、再取得を終了してから送信してください。',
      RECOVERY_INPUT_CHANGED: '依頼時から内容が変わっています。元の会話で回答を取り直してください。'
    };
    return messages[error?.code] || '操作を完了できませんでした。時間をおいてお試しください。';
  }
  const errorInHeader = (state, historical, codePanel) => !!(state.error?.message && !historical && (codePanel.open || !(state.phase === 'incomplete' && (state.artifacts || []).some(a => a.error?.message === state.error.message || a.result?.artifactOutcome?.message === state.error.message))));
  function headerNoticeHtml(state, options, conn, historical, codePanel) {
    const rows = [];
    if (errorInHeader(state, historical, codePanel)) {
      const message = publicErrorMessage(state.error);
      rows.push({ kind: 'error', message: message + (state.proposalPending && !message.includes('案は更新していません') ? ' 案は更新していません。' : '') });
    }
    if (conn.connected === false || conn.available === false) rows.push({ kind: 'connection', message: 'AIサービスへの接続を確認してください。' });
    if (options.notice) rows.push({ kind: 'notice', message: options.notice });
    if (!rows.length) return '';
    const first = rows[0], label = first.kind === 'error' ? state.error.code === 'MONTHLY_LIMIT_EXCEEDED' ? 'AIの利用状況を確認してください' : state.error.code === 'BUDGET_EXCEEDED' ? '今回のAI利用枠を確保できません' : ['CONTEXT_TOO_LARGE', 'PAYLOAD_TOO_LARGE'].includes(state.error.code) ? '送信する設定が入力上限を超えています' : state.error.code === 'MODEL_OUTPUT_INVALID' ? '回答を完了できませんでした' : state.error.code === 'TIMEOUT' ? 'AIの応答が制限時間を超えました' : '処理を完了できませんでした' : first.kind === 'connection' ? '接続を確認してください' : 'お知らせ';
    return `<details class="ktr-header-notice" data-release-panel="header-notice" data-release-notice="${esc(JSON.stringify(rows))}"><summary><span role="${first.kind === 'error' ? 'alert' : 'status'}">${esc(label)}</span>${rows.length > 1 ? `<small>ほか${rows.length - 1}件</small>` : ''}</summary><div class="ktr-header-notice-body" tabindex="0" aria-label="通知の詳細">${rows.map(row => `<section><p${row.kind === 'error' ? ' class="ktr-error"' : ''}>${esc(row.message)}</p>${row.kind === 'connection' ? button('connect', '接続する') : ''}</section>`).join('')}${button('close-notice', '通知を閉じる')}</div></details>`;
  }
  function chatModeHtml(state, options, smalltalk) {
    if (!options.smalltalk) return '<h2 class="ktr-pane-title">相談</h2>';
    const disabled = busy.has(state.phase) || !!options.sending || !!smalltalk?.pending;
    return '<div class="ktr-chat-mode" role="group" aria-label="チャットの種類">' +
      button('smalltalk-close', 'アプリの相談', { disabled, extra: ' aria-pressed="' + !smalltalk?.open + '"' }) +
      button('smalltalk-open', '雑談', { disabled, extra: ' aria-pressed="' + !!smalltalk?.open + '"' }) +
      '<span class="ktr-note">' + (smalltalk?.open ? 'クレジット消費なし・契約ごとの雑談枠' : '設定をもとに相談') + '</span></div>';
  }
  function smalltalkHtml(s, conn) {
    const disabled=s.pending||conn.canSmalltalk!==true;
    const quota=s.usage;
    const monthlyLimit=conn.smalltalkMonthlyLimit || quota?.monthly.limit;
    const renewal=quota?.monthly.resetsAt ? '次回更新：'+new Date(quota.monthly.resetsAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+'（日本時間）。' : '次回更新日は接続後に確認できます。';
    const count=(quota ? '今回の契約期間 '+quota.monthly.used+'/'+monthlyLimit+'回（契約全体で共有）' : monthlyLimit ? '1契約につき月'+monthlyLimit+'回。' : '月の上限は接続先から確認します。')+'1日制限はありません。'+renewal+'未使用分の繰越はありません。送信開始後は中断しても1回に数えます。';
    const exhausted=quota&&quota.monthly.used>=monthlyLimit;
    const resets=exhausted ? new Date(quota.monthly.resetsAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+'（日本時間）から利用できます。' : '';
    return '<p class="ktr-note">アプリの設定は送りません。入力した文章と直近3往復までの雑談をAIへ送ります。</p><details data-release-panel="smalltalk-quota"><summary>無料枠について</summary><p>'+esc(count)+'</p><p>'+esc(resets)+'</p></details>'+
      '<div class="ktr-chat-log" aria-label="雑談の記録"><div class="ktr-messages">'+s.turns.map(t=>'<article class="ktr-message ktr-user"><strong>あなた</strong><p style="white-space:pre-wrap">'+esc(t.user)+'</p></article>'+(t.reply?'<article class="ktr-message ktr-assistant"><strong>AI</strong><p style="white-space:pre-wrap">'+esc(t.reply)+'</p>'+'</article>':'')).join('')+(s.pending?'<div class="ktr-chat-pending" role="status">'+activity+'返答を考えています</div>':'')+'</div></div>'+
      (s.turns.some(t => t.reply) ? '<div class="ktr-actions">' + button('smalltalk-handoff', 'アプリの相談へ', {disabled:s.pending}) + '</div><p class="ktr-note">雑談の経緯と条件を下書きに移します。送信は内容を確認してから行えます。</p>' : '') +
      (s.error?'<p class="ktr-error" role="alert">'+esc(s.error)+'</p>':'')+(exhausted?'<p class="ktr-note">'+esc(resets)+'</p>':'')+
      (conn.canSmalltalk!==true?'<p class="ktr-note">雑談には対応したAIサービスと有効なToolkit契約での接続が必要です。</p>':'')+
      '<div class="ktr-composer"><label for="kt-smalltalk-input">雑談（100文字以内）</label><textarea id="kt-smalltalk-input" '+(s.pending?'disabled':'')+' placeholder="ちょっとひと息、話してみましょう">'+esc(s.draft)+'</textarea><div class="ktr-compose-actions"><span>100文字以内・クレジット消費なし</span>'+button(s.pending?'smalltalk-cancel':'smalltalk-send',s.pending?'中断する':'送信',{primary:!s.pending,disabled:!s.pending&&disabled})+'</div></div>';
  }
  function planWaitText(start) {
    const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
    const elapsed = seconds < 60 ? seconds + '秒' : Math.floor(seconds / 60) + '分' + (seconds % 60) + '秒';
    return '経過 ' + elapsed + (seconds >= 60 ? '。複数の設定を含む計画は数分かかることがあります。この画面を開いたままお待ちください。' : '');
  }
  function waitingForPlan(state) {
    return state.phase === 'building' && !state.plan && Number.isFinite(state.planStartedAt);
  }
  function render(state, options = {}) {
    const smalltalk = options.smalltalk?.getState();
    const conn = connectionOf(options), last = (state.runs || []).at(-1), historical = options.selectedRunId ? (state.runs || []).find(r => r.id === options.selectedRunId) : null;
    const codePanel = typeof options.codePanelState === 'function' ? options.codePanelState() : {};
    const creation = state.phase === 'incomplete' ? creationMessage(state) : null;
    const currentPhaseText = state.phase === 'checking-result' ? state.progress || phaseText[state.phase] : phaseText[state.phase];
    const codeAttention = codePanel.open && !historical ? (creation?.title || (state.phase === 'blocked' ? '反映前の確認が完了していません。' : '')) : '';
    const explanation = !historical ? (state.explanations || []).find(item => item.id === state.explanationId) : null;
    let body = '';
    if (historical) body = runHtml(historical, { ...options, operationBusy: busy.has(state.phase) }, true);
    else if (busy.has(state.phase)) body = `<section class="ktr-section ktr-progress" aria-live="polite"><div class="ktr-working-heading">${activity}<h2>${esc(state.phase === 'consulting' ? '返答を考えています' : currentPhaseText)}</h2></div><p role="status">${esc(state.progress || (state.phase === 'consulting' ? '返答を作成しています。' : '処理を進めています。'))}</p>${waitingForPlan(state) ? `<p class="ktr-note" role="timer" aria-live="off" data-plan-elapsed>${planWaitText(state.planStartedAt)}</p>` : ''}${['consulting', 'building', 'preparing'].includes(state.phase) ? button('cancel', '中断する') : '<p class="ktr-note">処理が終わるまで、この画面を開いたままにしてください。</p>'}</section>${explanation ? explanationHtml(explanation) : state.adopted || state.proposal ? proposalHtml(state, { ...options, readOnly: true, proposal: state.adopted || state.proposal }) : ''}`;
    else if (explanation) body = explanationHtml(explanation);
    else if (state.phase === 'proposal') body = proposalHtml(state, options);
    else if (state.phase === 'review') body = reviewHtml(state, options);
    else if (state.phase === 'incomplete') body = incompleteHtml(state, options);
    else if (state.phase === 'unchanged') body = noWritesHtml(state);
    else if (state.phase === 'blocked' && state.error?.code === 'PLAN_QUESTION' && state.plan) body = planQuestionsHtml(state);
    else if (state.phase === 'blocked') body = `<section class="ktr-section"><h2>内容を確認してください</h2>${list([...new Map((state.prepared?.reasons || []).map(r => [textOf(r), r])).values()], 'ktr-reasons')}${state.error?.code === 'PLAN_QUESTION' ? list((state.plan?.questions || []).map(question => ({ text: typeof question === 'string' ? question : question.question || textOf(question) }))) : ''}<p>現在の内容は反映していません。変更や回答は相談欄に入力してください。</p>${workspace.canReprepare(state) ? reprepareHtml(options) : ''}</section>`;
    else if (state.phase === 'result') body = runHtml((state.runs || []).find(run => run.id === state.resultRunId) || last, options);
    else if (state.phase === 'rollback-confirm') body = rollbackHtml(state, options);
    else if (state.businessContext) body = '';
    else body = '<section class="ktr-section"><h2>変更案</h2><p class="ktr-note">相談すると、ここに案を表示します。内容を確認してから動作テスト環境に反映します。</p></section>';
    if(state.businessContext&&!historical&&!explanation) {
      const consultation=(typeof KTBusinessConsultationView!=='undefined'?KTBusinessConsultationView:require('./release-business-consultation-view.js').KTBusinessConsultationView).render(state,conn,busy.has(state.phase)||!!state.responseRecovery||!!options.sending||!!options.switching);
      body=busy.has(state.phase)||state.phase==='blocked'?body+consultation:consultation+body;
    }
    if(state.businessContext&&!historical&&explanation) {
      // Keep the consultation source visible while reading another document,
      // without repeating its workflow or changing the saved consultation.
      const reference=businessContextReference(state, busy.has(state.phase)||!!options.sending||!!options.switching);
      body=busy.has(state.phase)?body+reference:reference+body;
      if(state.phase==='blocked' && state.error?.code==='PLAN_QUESTION' && state.plan) body=planQuestionsHtml(state)+body;
      else if(state.phase==='blocked') body='<section class="ktr-section"><h2>内容を確認してください</h2>'+list([...new Map((state.prepared?.reasons||[]).map(r=>[textOf(r),r])).values()],'ktr-reasons')+(state.error?.code==='PLAN_QUESTION'?list((state.plan?.questions||[]).map(question=>({text:typeof question==='string'?question:question.question||textOf(question)}))):'')+'<p>現在の内容は反映していません。変更や回答は相談欄に入力してください。</p></section>'+body;
    }
    if (state.phase === 'blocked' && state.prepared && !historical && !explanation) body += adoptedSettingsHtml(state);
    if(state.businessPlanContext&&!state.businessContext&&!historical)body='<aside class="ktr-section"><p>業務分析と確認した運用をもとにした仮案です。質問への回答や修正は相談欄へ入力できます。</p>'+button('business-start','業務の確認へ戻る',{id:state.businessPlanContext.analysisId,extra:state.businessPlanContext.selection.ruleId?' data-business-rule="'+esc(state.businessPlanContext.selection.ruleId)+'"':''})+'</aside>'+body;
    const stage = explanation && !busy.has(state.phase) ? 'explanation' : state.businessContext && !historical && !busy.has(state.phase) && stageOf(state.phase, false) === 'empty' ? 'business' : stageOf(state.phase, !!historical), [stageIcon, stageTitle] = stageLabel[stage];
    if(state.responseRecovery&&!historical&&!['consulting','building','preparing'].includes(state.phase))body='<section class="ktr-section" data-response-recovery><p>回答を受け取れていない可能性があります。保存済みの回答を取り直します。AIの再実行・追加クレジット消費はありません（30日以内）。</p><div class="ktr-actions">'+button('recover-response','回答を取り直す',{primary:true,disabled:['recovering','consulting','building','preparing'].includes(state.phase)})+button('discard-response-recovery','再取得を終了',{disabled:['recovering','consulting','building','preparing'].includes(state.phase)})+'</div></section>'+body;
    const support = historical || explanation ? '' : `${codeHtml(state)}${verificationHtml(state)}`;
    const runHistory = !explanation && state.runs?.length ? `<details data-release-panel="runs"><summary>これまでの反映</summary><ul>${state.runs.map((run, index) => `<li>${button('history', run.goal || `反映 ${index + 1}`, { id: run.id })} <span>${esc(run.rollback?.status === 'complete' ? '元に戻し済み' : ({ complete: '反映済み', partial: '一部反映', failed: '未完了', unknown: '結果未確認' }[run.status] || '処理中'))}</span></li>`).join('')}</ul></details>` : '';
    return `<div class="ktr-workspace${codePanel.open ? ' ktr-code-open' : ''}" data-release-phase="${esc(state.phase)}"><style>${styles}</style><div class="ktr-content"><header class="ktr-header"><div class="ktr-heading"><div class="ktr-title-line"><strong>${esc(options.appName || 'アプリの相談')}</strong>${headerNoticeHtml(state, options, conn, historical, codePanel)}</div><div class="ktr-heading-meta"><span class="ktr-environment">動作テスト環境</span><div data-release-history-status>${historyStatusHtml(options)}</div></div></div><div class="ktr-header-tools"><nav class="ktr-tools" aria-label="接続とアプリ情報"><span class="ktr-connection-status">${esc(conn.connected === false ? '未接続' : conn.available === false ? 'AIを利用できません' : conn.connected === true ? 'AIに接続済み' : '接続を確認してください')}</span>${button('connect', '接続')}<details class="ktr-more" data-release-panel="header-more"><summary>その他</summary><div class="ktr-more-content">${button('details', 'アプリの情報を見る')}</div></details></nav></div></header>
      <div class="ktr-layout"><section class="ktr-conversation" aria-label="相談"><div class="ktr-conversation-tools">${chatModeHtml(state, options, smalltalk)}${typeof options.onHistory === 'function' ? button('saved-history', '保存した会話', { disabled: busy.has(state.phase) || !!options.sending || !!options.switching }) : ''}</div>${smalltalk?.open ? smalltalkHtml(smalltalk, conn) : `${codeAttention ? `<aside class="ktr-code-attention" role="status"><p>${esc(codeAttention)}</p>${button('code', '変更案・結果を見る')}</aside>` : ''}${codePanel.open && busy.has(state.phase) ? `<div class="ktr-code-progress" role="status">${activity}<span>${esc(state.progress || (state.phase === 'consulting' ? '返答を作成しています。' : phaseText[state.phase]))}</span>${['consulting', 'building', 'preparing'].includes(state.phase) ? button('cancel', '中断する') : ''}</div>` : ''}<div class="ktr-chat-log" data-release-panel="conversation" tabindex="0" aria-label="相談の記録">${historyHtml(state.messages)}${state.phase === 'consulting' && !historical && !codePanel.open ? `<div class="ktr-chat-pending" role="status">${activity}<span>返答を待っています</span></div>` : ''}</div><nav class="ktr-compose-tools" aria-label="相談を始める">${entryButton('diagnose', 'アプリを診断', '設定やJSの不整合・改善点を確認', '3クレジット', { disabled: !!state.responseRecovery || !!smalltalk?.open || busy.has(state.phase) || conn.connected === false || conn.available === false || conn.canRunDiagnosis !== true || conn.canDiagnose !== true || !!options.sending || !!historical, title: conn.canDiagnose !== true ? '3クレジットの診断に対応したAIサービスへの接続・更新が必要です' : conn.canRunDiagnosis !== true ? 'アプリ診断には3クレジットが必要です。［接続］で残数を確認してください' : '設定や登録済みJavaScriptの不整合・改善点をAIで確認します（1回3クレジット）' })}${entryButton('understand-business', '業務工程を読み解く', '工程ごとの担当・入力・通知を整理', '10クレジット', { disabled: !!smalltalk?.open, note: '設定確認は無料', title: 'プロセスを軸に、誰が・いつ・何をするか、入力・通知・次へ進む条件を根拠付きで整理します。工程の整理は1回10クレジット、設定確認は無料です。' })}${entryButton('documents', '資料を作る', '設定や相談内容を説明・引き継ぎ資料に', '2クレジット', { disabled: !!smalltalk?.open, title: '設定や相談内容を、説明・引き継ぎ用の資料にまとめます。作成・修正は1回2クレジットです。' })}<details class="ktr-entry-help" data-release-panel="entry-help"><summary>使い分け</summary><dl><dt>アプリを診断 · 3クレジット／回</dt><dd>設定やJSの不整合・改善点を確認します。</dd><dt>業務工程を読み解く · 整理10クレジット／回</dt><dd>工程の順序と分岐、担当・入力内容・通知・次へ進む条件を整理します。設定確認は無料です。</dd><dt>資料を作る · 作成・修正2クレジット／回</dt><dd>設定や相談内容を、説明・引き継ぎ資料にまとめます。</dd></dl></details></nav>${composer(state, { ...options, historical: !!historical })}`}</section><section class="ktr-detail-pane" aria-label="案とコード"><nav class="ktr-pane-tools" aria-label="右ペインの表示">${codePanel.available ? button('code', codePanel.open ? '変更案・結果を見る' : 'コード・差分を見る', { extra: ' aria-expanded="' + !!codePanel.open + '" aria-controls="' + esc(codePanel.id) + '"' }) : ''}</nav><main class="ktr-current"${codePanel.open ? ' hidden' : ''} aria-label="説明・変更案・反映結果" data-release-stage="${stage}">${explanationNavigation(state, explanation, historical)}<header class="ktr-stage-header"><span class="ktr-stage-icon" aria-hidden="true">${stageIcon}</span><span>${esc(historical ? '過去の反映記録' : stageTitle)}</span></header>${body}${support || runHistory ? `<div class="ktr-support">${support}${runHistory}</div>` : ''}</main></section></div></div></div>`;
  }
  function create(host, options = {}) {
    if (!host || !options.controller) throw new Error('作業面を表示するための情報がありません。');
    const controller = options.controller;
    let draft = '', selectedRunId = null, notice = '', disposed = false, sending = false, switching = false;
    const expanded = new Set(), displayListeners = new Set(), draftListeners = new Set(), workflowPositions = new Map();
    let previousWorkflowKey = null, previousOverviewVisible = false, overviewControls = null;
    function clearWorkflowPositions() { workflowPositions.clear(); previousWorkflowKey = null; previousOverviewVisible = false; }
    function workflowKey(state) {
      if(selectedRunId) return null;
      const document=(state.explanations||[]).find(item=>item.id===state.explanationId);
      if(document) return JSON.stringify(['document',document.id,document.createdAt,document.sourceScope?.snapshotId,document.snapshot?.snapshotId]);
      const h=state.businessContext;
      return h?JSON.stringify(['business',h.analysisId,h.analysisHash]):null;
    }
    let panelsRendered = false, composerHeight = '', composerScrollTop = 0, previousMarkup = null, previousTaskId = null, previousVersion = null;
    let previousPhase = controller.getState().phase, previousRunId = null, previousMessageCount = 0, previousExplanationId = null, previousSmalltalkSignature = null;
    let planTimer = null;
    function stopPlanTimer() {
      if (planTimer !== null) clearInterval(planTimer);
      planTimer = null;
    }
    function draw(state = controller.getState(), capturePanels = true) {
      if (disposed) return;
      if (waitingForPlan(state) && !selectedRunId) {
        if (planTimer === null) planTimer = setInterval(() => {
          const node = host.querySelector?.('[data-plan-elapsed]');
          if (node) node.textContent = planWaitText(controller.getState().planStartedAt);
        }, 1000);
      } else stopPlanTimer();
      const smallState=options.smalltalk?.getState(), smallSignature=smallState?.open ? smallState.turns.length+':'+smallState.turns.filter(t=>t.reply!==null).length+':'+smallState.pending : null;
      const input = host.querySelector?.('#kt-release-input');
      if (input) { draft = input.value; composerHeight = input.style?.height || ''; composerScrollTop = input.scrollTop || 0; }
      const markup = render(state, { ...options, draft, sending: sending || switching || !!smallState?.pending, switching, selectedRunId, notice });
      // Returning to an unchanged conversation must not rebuild every message and
      // input. Compare actual markup, not message counts or lossy state hashes.
      // Workflow readers retain their existing remount/resize lifecycle.
      if (capturePanels && panelsRendered && !overviewControls && state.taskId === previousTaskId && state.version === previousVersion && state.phase === previousPhase && selectedRunId === previousRunId && state.explanationId === previousExplanationId && markup === previousMarkup) {
        for (const listener of displayListeners) listener();
        return;
      }
      // A native toggle event can still be queued when an input causes redraw.
      // Snapshot the visible panel state synchronously before replacing the DOM.
      if(capturePanels && panelsRendered)host.querySelectorAll?.('details[data-release-panel]').forEach(el=>{if(el.open)expanded.add(el.dataset.releasePanel);else expanded.delete(el.dataset.releasePanel);});
      const activeControl = host.ownerDocument?.activeElement;
      const businessFocus=activeControl?.dataset?.businessInput, businessSelection=businessFocus?[activeControl.selectionStart,activeControl.selectionEnd]:null;
      const toolbarFocus = activeControl?.closest?.('.ktr-header-tools, .ktr-conversation-tools, .ktr-pane-tools, .ktr-compose-tools')
        ? activeControl.dataset?.releaseAction || (activeControl.matches?.('.ktr-more>summary') ? 'header-more' : null) : null;
      const smallInput = host.querySelector?.('#kt-smalltalk-input'), smallFocused = smallInput && host.ownerDocument?.activeElement === smallInput;
      const smallSelection = smallFocused ? [smallInput.selectionStart, smallInput.selectionEnd] : null;
      const focused = !!input && host.ownerDocument?.activeElement === input;
      const selection = focused ? [input.selectionStart, input.selectionEnd] : null;
      const activeSuggestion = host.ownerDocument?.activeElement?.dataset;
      const suggestionFocus = activeSuggestion?.releaseSuggestion ? { id: activeSuggestion.releaseSuggestion, task: activeSuggestion.releaseTask, version: activeSuggestion.releaseVersion } : null;
      const log = host.querySelector?.('.ktr-chat-log'), current = host.querySelector?.('.ktr-current'), layoutTop = host.querySelector?.('.ktr-layout')?.scrollTop || 0, contentTop = host.querySelector?.('.ktr-content')?.scrollTop || 0;
      const previousOverview = host.querySelector?.('.ktr-workflow-overview-canvas');
      if(previousWorkflowKey && overviewControls) {
        const reading=overviewControls.getState(), remembered=workflowPositions.get(previousWorkflowKey);
        const visible=previousOverviewVisible && previousOverview?.clientWidth>0;
        // Selection and zoom are valid while hidden; hidden scroll coordinates are not.
        workflowPositions.delete(previousWorkflowKey);
        workflowPositions.set(previousWorkflowKey,{...reading,left:visible?reading.left:(remembered?.left??0),top:visible?reading.top:(remembered?.top??0)});
        if(workflowPositions.size>32) workflowPositions.delete(workflowPositions.keys().next().value);
      }
      const overviewFocus = activeControl?.closest?.('[data-workflow-overview-root]') ? { key:activeControl.dataset?.workflowOverviewSelect, picker:activeControl.matches?.('[data-workflow-overview-picker]'), zoom:activeControl.matches?.('[data-workflow-overview-zoom]'), clear:activeControl.matches?.('[data-workflow-overview-clear]'), detail:activeControl.matches?.('.ktr-workflow-overview-detail') } : null;
      overviewControls?.dispose(); overviewControls = null;
      const logTop = log?.scrollTop || 0, followMessages = !log || log.scrollHeight - log.clientHeight - logTop < 24;
      const currentTop = previousPhase === state.phase && previousRunId === selectedRunId && previousExplanationId === state.explanationId ? current?.scrollTop || 0 : 0;
      const previousNotice = host.querySelector?.('[data-release-panel="header-notice"]');
      const noticeFocus = Array.from(previousNotice?.querySelectorAll('summary,[tabindex],button') || []).indexOf(host.ownerDocument?.activeElement);
      const noticeTop = previousNotice?.querySelector('.ktr-header-notice-body')?.scrollTop || 0;
      // Preserve the borrowed editor, its model and focus across conversation redraws.
      const codePanel = options.codePanelElement?.();
      const codeFocus = codePanel?.contains(host.ownerDocument?.activeElement) ? host.ownerDocument.activeElement : null;
      codePanel?.remove();
      host.innerHTML = markup;
      // Retain only one bounded snapshot (at most 512K UTF-16 code units).
      // Larger views still render in full; no content is truncated.
      previousMarkup = markup.length <= 512 * 1024 ? markup : null;
      previousTaskId = state.taskId; previousVersion = state.version;
      panelsRendered = true;
      if (codePanel) host.querySelector('.ktr-detail-pane').appendChild(codePanel);
      codeFocus?.focus?.({ preventScroll: true });
      const nextNotice = host.querySelector?.('[data-release-panel="header-notice"]'), sameNotice = nextNotice?.dataset.releaseNotice === previousNotice?.dataset.releaseNotice;
      if (!sameNotice) expanded.delete('header-notice');
      host.querySelectorAll?.('details[data-release-panel]').forEach(el => { if (expanded.has(el.dataset.releasePanel)) el.open = true; });
      // Reopen answer panels before restoring the focused field and its selection.
      if(businessFocus){const field=Array.from(host.querySelectorAll?.('[data-business-input]')||[]).find(el=>el.dataset.businessInput===businessFocus);field?.focus?.({preventScroll:true});if(businessSelection)field?.setSelectionRange?.(...businessSelection);}
      if (noticeFocus >= 0 && nextNotice) (sameNotice && nextNotice.open ? nextNotice.querySelectorAll('summary,[tabindex],button')[noticeFocus] : nextNotice.querySelector('summary'))?.focus?.({ preventScroll: true });
      if (sameNotice && nextNotice?.open) nextNotice.querySelector('.ktr-header-notice-body').scrollTop = noticeTop;
      const nextInput = host.querySelector?.('#kt-release-input');
      if (nextInput) { nextInput.value = draft; if (nextInput.style) nextInput.style.height = composerHeight; }
      if (toolbarFocus) host.querySelector(toolbarFocus === 'header-more' ? '.ktr-more>summary' : '[data-release-action="' + toolbarFocus + '"]')?.focus({ preventScroll: true });
      const nextSmall=host.querySelector?.('#kt-smalltalk-input');
      if(smallFocused&&nextSmall&&!nextSmall.disabled){nextSmall.focus({preventScroll:true});nextSmall.setSelectionRange?.(...smallSelection);}
      if (focused && nextInput && !nextInput.disabled) { nextInput.focus({ preventScroll: true }); if (selection && typeof nextInput.setSelectionRange === 'function') nextInput.setSelectionRange(...selection); }
      // Restore scrolling after focus/selection, which can scroll the textarea.
      if (nextInput) nextInput.scrollTop = composerScrollTop;
      if (suggestionFocus) {
        const checkbox = Array.from(host.querySelectorAll?.('[data-release-suggestion]') || []).find(el => el.dataset.releaseSuggestion === suggestionFocus.id && el.dataset.releaseTask === suggestionFocus.task && el.dataset.releaseVersion === suggestionFocus.version);
        if (checkbox && !checkbox.disabled) checkbox.focus?.({ preventScroll: true });
      }
      const nextLog = host.querySelector?.('.ktr-chat-log'), nextCurrent = host.querySelector?.('.ktr-current');
      if (nextLog) nextLog.scrollTop = followMessages && (state.messages?.length !== previousMessageCount || previousPhase !== state.phase || smallSignature !== previousSmalltalkSignature) ? nextLog.scrollHeight : logTop;
      if (nextCurrent) nextCurrent.scrollTop = currentTop;
      const nextLayout = host.querySelector?.('.ktr-layout'); if (nextLayout) nextLayout.scrollTop = layoutTop;
      const nextContent = host.querySelector?.('.ktr-content'); if (nextContent) nextContent.scrollTop = contentTop;
      const nextWorkflowKey=workflowKey(state), overview=host.querySelector?.('.ktr-workflow-overview-canvas');
      overviewControls = overviewReader.mount(host.querySelector?.('[data-workflow-overview-root]'), workflowPositions.get(nextWorkflowKey));
      if (overviewFocus && nextWorkflowKey === previousWorkflowKey) {
        const root=host.querySelector?.('[data-workflow-overview-root]');
        const control=overviewFocus.key ? Array.from(root?.querySelectorAll('[data-workflow-overview-select]')||[]).find(el=>el.dataset.workflowOverviewSelect===overviewFocus.key) : root?.querySelector(overviewFocus.picker?'[data-workflow-overview-picker]':overviewFocus.zoom?'[data-workflow-overview-zoom]':overviewFocus.clear?'[data-workflow-overview-clear]':'.ktr-workflow-overview-detail');
        control?.focus?.({preventScroll:true});
      }
      previousWorkflowKey=nextWorkflowKey;
      previousOverviewVisible=!!overview && overview.clientWidth>0;
      for (const listener of displayListeners) listener();
      previousSmalltalkSignature = smallSignature; previousPhase = state.phase; previousRunId = selectedRunId; previousExplanationId = state.explanationId; previousMessageCount = state.messages?.length || 0;
    }
    // Autosave status changes must not replace the composer during IME input.
    function updateHistoryStatus() {
      if (disposed) return;
      const slot = host.querySelector?.('[data-release-history-status]');
      if (!slot) return;
      const markup = historyStatusHtml(options);
      if (slot.innerHTML === markup) return;
      previousMarkup = null;
      const previous = slot.querySelector('details'), wasOpen = !!previous?.open;
      const hadFocus = !!previous && previous.querySelector('summary') === host.ownerDocument?.activeElement;
      const scrollTop = previous?.querySelector('.ktr-history-status-message')?.scrollTop || 0;
      slot.innerHTML = markup;
      const next = slot.querySelector('details');
      if (next && wasOpen) { next.open = true; expanded.add('history-status'); }
      else expanded.delete('history-status');
      if (next && hadFocus) next.querySelector('summary')?.focus?.({ preventScroll: true });
      if (next?.open) { const message = next.querySelector('.ktr-history-status-message'); if (message) message.scrollTop = scrollTop; }
    }
    function updateDraftGuard() {
      // These controls are updated without render(). The DOM no longer matches
      // its cached HTML, even if a later canceled operation restores the state.
      previousMarkup = null;
      const state = controller.getState();
      const pending = draftPending({ draft, smalltalk: options.smalltalk, sending: sending || switching });
      host.querySelectorAll?.('[data-release-base-disabled]').forEach(el => { const conn=connectionOf(options); const base=el.dataset.releaseAction==='adopt' && state.phase==='proposal' ? !!state.proposalPending || workspace.questions(state.proposal,state.answers).length>0 || conn.connected===false || conn.available===false || conn.canPlan===false || conn.canCreate===false : el.dataset.releaseBaseDisabled === 'true'; el.disabled = base || pending || !!state.responseRecovery || (el.dataset.releaseAction === 'adopt' && workspace.hasProposalFeedback(state)); });
      host.querySelectorAll?.('[data-release-draft-note]').forEach(el => { el.hidden = !pending; });
      const sendButton = host.querySelector?.('[data-release-action="send"]');
      if (sendButton) { sendButton.disabled = !canSend(); sendButton.textContent = proposalFeedbackPending(state) ? 'まとめて送信' : '送信'; }
      const purposeHint = host.querySelector?.('.ktr-request-purpose'); if(purposeHint)purposeHint.hidden=proposalFeedbackPending(state);
      const priceHint = host.querySelector?.('.ktr-compose-actions>.ktr-note'); if(priceHint)priceHint.textContent=composerHint(state,{historical:!!selectedRunId},connectionOf(options));
      host.querySelectorAll?.('[data-release-suggestion]').forEach(el => { el.disabled = sending || switching || !!selectedRunId || state.phase !== 'proposal' || !!state.responseRecovery || Number(el.dataset.releaseTask) !== state.taskId || Number(el.dataset.releaseVersion) !== state.version; });
    }
    function setDraft(value) {
      if (disposed) return false;
      const next = String(value ?? ''), changed = next !== draft;
      draft = next;
      const input = host.querySelector?.('#kt-release-input');
      if (input && input.value !== draft) input.value = draft;
      updateDraftGuard();
      if (changed) for (const listener of draftListeners) listener(draft);
      return changed;
    }
    function inputChanged(event) { if(event.target?.dataset?.releaseDecision){ const el=event.target; if(!disposed && !sending && !switching && !selectedRunId && !el.disabled)controller.setDecisionDraft(el.dataset.releaseDecision,el.value,{taskId:Number(el.dataset.releaseTask),version:Number(el.dataset.releaseVersion)}); return; } if(event.target?.dataset?.businessInput){controller.setBusinessDraft(event.target.dataset.businessInput,event.target.value);return;} if(event.target?.id==='kt-smalltalk-input'){options.smalltalk?.setDraft(event.target.value);return;} if (event.target?.id === 'kt-release-input') setDraft(event.target.value); }
    function canSend(purpose = composerPurpose(controller.getState())) {
      const state = controller.getState(), conn = connectionOf(options);
      return !disposed && !state.responseRecovery && !options.smalltalk?.getState().open && !options.smalltalk?.getState().pending && !sending && !switching && !busy.has(state.phase) && !state.runs?.some(run => run.id === selectedRunId) && conn.connected !== false && conn.available !== false && (purpose === 'diagnosis' ? conn.canDiagnose === true && conn.canRunDiagnosis === true : purpose === 'business' ? conn.canUnderstandBusiness === true && conn.canCreateBusiness === true : purpose === 'document' ? !documentBlocked(conn) : conn.canConsult !== false);
    }
    async function send(request, onStart, suggestionReference = null, requestOptions = null) {
      const businessChange = requestOptions?.businessChange;
      const fromDocument = typeof request === 'string' && !suggestionReference;
      const explicitPurpose = requestOptions?.diagnosis ? 'ideation' : 'document';
      if (!canSend(businessChange ? 'consultation' : requestOptions?.diagnosis ? 'diagnosis' : requestOptions?.businessSnapshot ? 'business' : fromDocument ? explicitPurpose : composerPurpose(controller.getState()))) return false;
      const input = host.querySelector?.('#kt-release-input'), fromTemplate = typeof request === 'string' && !suggestionReference;
      const freeText = String(input?.value ?? draft);
      const current = controller.getState();
      if (!businessChange && !fromTemplate && !suggestionReference && proposalFeedbackPending(current)) suggestionReference = { taskId:current.taskId, version:current.version };
      if (suggestionReference) suggestionReference = { ...suggestionReference, text:freeText };
      const value = String(businessChange ? '選択した変更希望で仮案を相談してください。' : suggestionReference ? workspace.proposalFeedbackRequest(current, freeText) : fromTemplate ? request : freeText).trim();
      if (!value) return false;
      sending = true; updateDraftGuard();
      let cleared = false, businessCleared = false, sentTaskId = null, previousMessages = null;
      const restoreUnsentInput = () => {
        // Once accepted into the conversation, a sent message is not a draft.
        if (previousMessages && controller.getState().messages?.some(message => message.role === 'user' && !previousMessages.has(message.id))) return;
        const activeInput = host.querySelector?.('#kt-release-input');
        if (businessCleared && !disposed && controller.getState().taskId === sentTaskId && !controller.getBusinessDraft(businessChange.inputId)) controller.setBusinessDraft(businessChange.inputId,businessChange.text);
        if (!cleared || disposed || controller.getState().taskId !== sentTaskId || String(activeInput?.value ?? draft).trim()) return;
        setDraft(freeText);
      };
      try {
        if (requestOptions?.signal?.aborted) return false;
        if (typeof options.beforeSend === 'function' && await options.beforeSend() === false) return false;
        if (requestOptions?.signal?.aborted) return false;
        const conn = connectionOf(options);
        if (disposed || busy.has(controller.getState().phase) || conn.connected === false || conn.available === false || (requestOptions?.diagnosis ? conn.canDiagnose !== true || conn.canRunDiagnosis !== true : requestOptions?.businessSnapshot ? conn.canUnderstandBusiness !== true || conn.canCreateBusiness !== true : (fromTemplate ? explicitPurpose : composerPurpose(controller.getState())) === 'document' ? documentBlocked(conn) : conn.canConsult === false)) return false;
        if (!fromTemplate && String(host.querySelector?.('#kt-release-input')?.value ?? draft) !== freeText) return false;
        if (businessChange?.inputId && controller.getBusinessDraft(businessChange.inputId) !== businessChange.text) return false;
        if (businessChange && (connectionOf(options).canConsultBusiness !== true || !controller.prepareBusinessChange(businessChange.id, businessChange.text, businessChange.relationToHypothesis))) return false;
        if (suggestionReference && (controller.getState().taskId !== suggestionReference.taskId || controller.getState().version !== suggestionReference.version)) return false;
        sentTaskId = controller.getState().taskId;
        previousMessages = new Set((controller.getState().messages || []).map(message => message.id));
        if (businessChange?.inputId) { businessCleared = true; controller.setBusinessDraft(businessChange.inputId,''); }
        if (!fromTemplate && (!businessChange || businessChange.fromComposer)) { cleared = true; setDraft(''); }
        selectedRunId = null; notice = '';
        onStart?.();
        const sent = suggestionReference ? await controller.updateSuggestions(suggestionReference) : await controller.send(value, businessChange ? {requestPurpose:'consultation',composerDraft:businessChange.fromComposer?freeText:null} : fromTemplate ? { ...requestOptions, requestPurpose: explicitPurpose } : undefined);
        if (sent === false) restoreUnsentInput();
        return sent !== false;
      } catch (error) { restoreUnsentInput(); throw error; } finally { sending = false; draw(); }
    }
    async function act(action, id, target = {}) {
      if (disposed || switching) return;
      const state = controller.getState();
      if(action==='smalltalk-cancel')return options.smalltalk?.cancel();
      if(options.smalltalk?.getState().pending)return;
      if(action==='smalltalk-open'||action==='smalltalk-close'){
        if(sending||busy.has(state.phase))return;
        if (action === 'smalltalk-close' && options.smalltalk?.getState().open) return options.smalltalk.close();
        if (action === 'smalltalk-open' && !options.smalltalk?.getState().open) return options.smalltalk?.toggle();
        return;
      }
      if(action==='smalltalk-send')return sendSmalltalk();
      if(action==='smalltalk-handoff'){
        if(sending||busy.has(state.phase))return;
        const text = options.smalltalk?.handoff();
        if (!text) return;
        const next = !draft.trim() ? text : draft.includes(text) ? draft : draft + '\n\n' + text;
        if (next.length > 2000) {
          notice = '既存の下書きと合わせると2,000文字を超えます。アプリの相談で下書きを短くしてから引き継いでください。';
          draw(); return;
        }
        options.smalltalk.close();controller.setConsultationTarget(null);controller.setRequestPurpose('consultation');setDraft(next);return;
      }
      if(options.smalltalk?.getState().open && (draftActions.has(action)||['diagnose','understand-business','documents','send'].includes(action)))return;
      if (draftActions.has(action) && draftPending({ draft: host.querySelector?.('#kt-release-input')?.value ?? draft, sending })) return;
      if(action.startsWith('business-')) {
        if(sending||busy.has(state.phase)||selectedRunId)return;
        const B=typeof KTBusinessConsultation!=='undefined'?KTBusinessConsultation:require('./release-business-consultation.js').KTBusinessConsultation;
        if(action==='business-start'){if(await controller.startBusiness(id,target.dataset.businessRule||null)){controller.setRequestPurpose('consultation');controller.showChanges();}return;}
        if(action==='business-close')return controller.closeBusiness();
        if(action==='business-mode')return controller.setBusinessMode(id);
        if(action==='business-check')return controller.checkBusiness();
        if(action==='business-ack')return controller.acknowledgeBusiness();
        if(action==='business-attach')return controller.attachBusinessStatement(id,(state.businessContext.attachmentExcludedIds||[]).includes(id));
        if(action==='business-withdraw')return controller.withdrawBusiness(id);
        if(action==='business-select')return controller.selectBusinessChange(id,!state.businessSelectedIds.includes(id));
        if(action==='business-record'){const kind=target.dataset.businessKind, status=target.dataset.businessState||'recorded';const raw=controller.getBusinessDraft(id);const q=(typeof KTBusinessConsultationView!=='undefined'?KTBusinessConsultationView:require('./release-business-consultation-view.js').KTBusinessConsultationView).questions(state).find(x=>x.questionId===id);const value=raw.trim()||(['unknown','deferred'].includes(status)?q?.text:'');if(!value){notice='保存する回答を入力してください。';draw();return;}if(controller.recordBusiness({kind,state:status,text:value,relationToHypothesis:controller.getBusinessDraft('relation:'+id)||'supplements',sourceQuestionRef:q?{analysisId:state.businessContext.analysisId,questionId:id}:null, supersedes:target.dataset.businessSupersedes||null})){controller.setBusinessDraft(id,'');}return;}
        if(action==='business-draft'){const d=state.businessResult?.statementDrafts[Number(id)];if(d)return controller.recordBusiness({...d,state:'recorded',origin:'user_message_confirmed'});return;}
        if(action==='business-consult-change'){if(connectionOf(options).canConsultBusiness!==true||!canSend('consultation'))return; const inputId=target.dataset.businessInputId; const text=inputId?controller.getBusinessDraft(inputId):''; if(inputId&&!text.trim())return; return send(undefined,undefined,null,{businessChange:{id,inputId,text,relationToHypothesis:inputId?controller.getBusinessDraft('relation:'+inputId)||'supplements':undefined}});}
        if(action==='business-send'){if(connectionOf(options).canConsultBusiness!==true)return; return state.businessMode==='improve'?send(undefined,undefined,null,{businessChange:{text:String(host.querySelector?.('#kt-release-input')?.value??draft),fromComposer:true}}):send();}
        return;
      }
      if (action === 'send') {if(state.businessContext&&connectionOf(options).canConsultBusiness!==true){notice='対応するAIサービスへの更新が必要です。';draw();return;}if(state.businessContext&&state.businessMode==='improve')return send(undefined,undefined,null,{businessChange:{text:String(host.querySelector?.('#kt-release-input')?.value??draft),fromComposer:true}});return send();}
      if (action === 'diagnose') {
        if (connectionOf(options).canDiagnose !== true) return;
        return send('このアプリの設定と登録済みJavaScriptを診断してください。確認が必要な点と、任意の改善案を分けてください。', null, null, { diagnosis: true, consultationTarget: null });
      }
      if (action === 'consult-diagnosis') {
        if (!canSend('consultation') || String(host.querySelector?.('#kt-release-input')?.value ?? draft).trim()) {
          notice = '相談欄の入力は残しています。送信するか内容を整理してから、改善する項目を選んでください。'; draw(); return;
        }
        const document = state.explanations.find(e => e.id === id), index = Number(target.dataset?.releaseSection);
        const section = Number.isInteger(index) && index >= 0 ? document?.sections?.[index] : null;
        if (!document?.diagnosisSource || !section?.evidenceIds?.length) return;
        const excerpt = diagnosisExcerpt(document, section);
        controller.setConsultationTarget(null);
        controller.setRequestPurpose('consultation');
        setDraft('次の診断項目について改善を相談したいです。まだ変更は採用していません。現在の設定を確認し、変更範囲・順序・未確認事項・変更後の確認項目を整理してください。ほかの診断項目は取り込まないでください。\n\n' + '診断の取得元：動作テスト環境・アプリ ' + document.diagnosisSource.appId + '・設定の版 ' + (document.diagnosisSource.revision ?? '不明') + '。取得後の変更は未確認です。以下は診断時の説明です。根拠は今回取得する設定で確認してください。\n\n' + excerpt);
        host.querySelector?.('#kt-release-input')?.focus?.(); return;
      }
      if (['adopt','resume','reprepare','apply'].includes(action)&&state.businessReviewRequired){notice='運用の前提が変わりました。変更希望を整理して仮案を確認し直してください。';draw();return;}
      if (action === 'adopt' && connectionOf(options).canCreate === false) return;
      if (action === 'resume' && resumeBlocked(connectionOf(options))) return;
      if (action === 'plan-choice') {
        if (selectedRunId || sending || state.phase !== 'blocked' || state.error?.code !== 'PLAN_QUESTION') return;
        const [index, choiceIndex] = String(id).split('-');
        const q = state.plan?.questions?.[index], choice = q?.options?.[choiceIndex];
        if (typeof choice !== 'string') return;
        controller.setRequestPurpose('consultation');
        const line = q.question + '：' + choice;
        const alternatives = new Set(q.options.map(value => q.question + '：' + value));
        setDraft([...draft.split('\n').filter(text => text && !alternatives.has(text)), line].join('\n'));
        host.querySelector?.('#kt-release-input')?.focus?.();
        return;
      }
      if (action === 'focus-consultation') { if (!busy.has(state.phase)) { controller.setRequestPurpose('consultation'); host.querySelector?.('#kt-release-input')?.focus?.(); } return; }
      if (action === 'code') {
        const opened = options.onToggleCode?.();
        if (opened === false) host.querySelector?.('[data-release-action="code"]')?.focus?.({ preventScroll: true });
        return;
      }
      if (action === 'clear-consultation-target' && !sending) return controller.setConsultationTarget(null);
      if (action === 'update-suggestions') return send(undefined, undefined, { taskId: Number(target.dataset?.releaseTask), version: Number(target.dataset?.releaseVersion) });
      if (action === 'current') { selectedRunId = null; notice = ''; draw(); return; }
      if (action === 'history') { selectedRunId = id; draw(); return; }
      if (action === 'show-explanation' || action === 'show-changes') {
        if (busy.has(state.phase)) return;
        selectedRunId = null; notice = '';
        return action === 'show-explanation' ? controller.showExplanation(id) : controller.showChanges();
      }
      if (action === 'copy-explanation' || action === 'download-explanation') {
        const document = (state.explanations || []).find(item => item.id === id);
        if (!document) return;
        const markdown = explanationMarkdown(document);
        if (action === 'copy-explanation') {
          if (typeof options.onCopy !== 'function') { notice = '説明の本文を選択してコピーしてください。'; draw(); return; }
          await options.onCopy(markdown); notice = '説明をコピーしました。';
        } else {
          if (typeof options.onDownload !== 'function') return;
          await options.onDownload('アプリの説明.md', markdown, 'text/markdown;charset=utf-8'); notice = '説明を保存しました。';
        }
        draw(); return;
      }
      if (action === 'answer') { if(sending || selectedRunId)return; return controller.setDecisionDraft(id,target.dataset?.releaseAnswer || '',{taskId:Number(target.dataset?.releaseTask),version:Number(target.dataset?.releaseVersion)}); }
      if (action === 'new-task') {
        if (sending || busy.has(state.phase)) return;
        try {
          const pending = typeof options.onNewTask === 'function' ? options.onNewTask() : true;
          switching = true; draw();
          if (await pending === false) return false;
          if (disposed || sending || busy.has(controller.getState().phase)) return false;
          setDraft(''); selectedRunId = null; notice = ''; clearWorkflowPositions();
          return controller.newTask();
        } finally { switching = false; draw(); }
      }
      if (action === 'saved-history') {
        if (sending || busy.has(state.phase)) return;
        return options.onHistory?.();
      }
      if (action === 'cancel-rollback') return controller.cancelRollback();
      if (action === 'request-rollback') { selectedRunId = null; return controller.requestRollback(id); }
      if (action === 'rollback') return controller.rollback(id);
      if (action === 'reprepare') return controller.reprepare();
      if (action === 'recheck-apply') return controller.recheckApply(id);
      if (action === 'recheck-rollback') return controller.recheckRollback(id);
      if(action==='recover-response')return controller.recoverResponse();
      if(action==='discard-response-recovery')return controller.discardResponseRecovery();
      if (['adopt', 'resume', 'apply', 'cancel'].includes(action)) { notice = ''; return controller[action](); }
      if (action === 'copy-code' || action === 'download-code') {
        const artifact = state.artifacts.find(a => a.customizationId === id), result = artifact?.result;
        const body = bodyOf(result);
        if (typeof body !== 'string') return;
        if (action === 'copy-code') { if (typeof options.onCopy !== 'function') { notice = 'コードを選択してコピーしてください。'; draw(); return; } await options.onCopy(body); notice = 'コードをコピーしました。'; }
        else { if (typeof options.onDownload !== 'function') return; await options.onDownload(result.generated?.targetFile || result.targetFile || 'customization.js', body); notice = 'ファイルを保存しました。'; }
        draw(); return;
      }
      if (action === 'pending-changes') return options.onPendingChanges?.();
      if (action === 'understand-business') return options.onUnderstandBusiness?.();
      if (action === 'documents') return options.onDocuments?.({ request: send, canRequest: () => canSend('document'), hasDraft: () => !!String(host.querySelector?.('#kt-release-input')?.value ?? draft).trim() });
      const handlers = { connect: options.onConnect, 'refresh-connection': options.onRefreshConnection, details: options.onDetails, preview: options.onOpenPreview };
      if (typeof handlers[action] === 'function') { await handlers[action](); draw(); }
    }
    async function sendSmalltalk() {
      const doc = host.ownerDocument;
      let returnFocus = true;
      const movedAway = event => {
        if (!event.target?.closest?.('#kt-smalltalk-input,[data-release-action="smalltalk-send"]')) returnFocus = false;
      };
      // Only return focus for this send; do not interrupt another interaction while waiting.
      for (const name of ['pointerdown', 'focusin', 'keydown']) doc.addEventListener(name, movedAway);
      try {
        const sent = await options.smalltalk?.submit();
        const input = host.querySelector?.('#kt-smalltalk-input');
        if (sent && returnFocus && !disposed && options.smalltalk?.getState().open && input && !input.disabled && input.getClientRects().length && doc.visibilityState !== 'hidden' && doc.hasFocus()) input.focus({ preventScroll: true });
      } finally {
        for (const name of ['pointerdown', 'focusin', 'keydown']) doc.removeEventListener(name, movedAway);
      }
    }
    function closeNotice() {
      const panel = host.querySelector?.('[data-release-panel="header-notice"]');
      if (panel) { panel.open = false; expanded.delete('header-notice'); panel.querySelector('summary')?.focus?.({ preventScroll: true }); }
    }
    async function clicked(event) {
      const link = event.target?.closest?.('.ktr-workflow-process a[href^="#"],.ktr-workflow-stage a[href^="#"],.ktr-workflow-overview a[href^="#"],.ktr-workflow-unassigned a[href^="#"],.ktr-workflow-shared a[href^="#"]');
      if (link) {
        const article = link.closest('.ktr-business-consultation,.ktr-explanation') || host, id = link.getAttribute('href').slice(1);
        const destination = Array.from(article.querySelectorAll('[id]')).find(el => el.id === id);
        if (destination) {
          event.preventDefault?.();
          for (let parent = destination; parent && parent !== article; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
          article.querySelectorAll('.ktr-workflow-selected').forEach(el => el.classList.remove('ktr-workflow-selected'));
          destination.classList.add('ktr-workflow-selected');
          if (!destination.hasAttribute('tabindex')) destination.setAttribute('tabindex', '-1');
          destination.scrollIntoView({block:'start',inline:'nearest'}); destination.focus({preventScroll:true});
          return;
        }
      }
      const target = event.target?.closest?.('[data-release-action]') || (event.target?.dataset?.releaseAction ? event.target : null);
      if (!target || target.disabled) return;
      event.preventDefault?.();
      if (target.dataset.releaseAction === 'close-notice') { closeNotice(); return; }
      try { await act(target.dataset.releaseAction, target.dataset.releaseId, target); } catch (error) { notice = publicErrorMessage(error); draw(); }
    }
    function suggestionChanged(event) {
      const target = event.target;
      if (target?.matches?.('[data-workflow-scale]') && !disposed) {
        const diagram = target.closest('.ktr-workflow-diagram')?.querySelector('[data-workflow-diagram]');
        const scale = Number(target.value), width = Number(diagram?.dataset.naturalWidth), height = Number(diagram?.dataset.naturalHeight);
        if (diagram && [0.5, 0.75, 1, 1.25, 1.5].includes(scale) && width > 0 && height > 0) {
          diagram.style.width = width * scale + 'px'; diagram.style.height = height * scale + 'px';
        }
        return;
      }
      if (!target?.dataset?.releaseSuggestion || target.disabled || disposed || sending || switching || selectedRunId) return;
      controller.selectSuggestion(target.dataset.releaseSuggestion, target.checked === true, { taskId: Number(target.dataset.releaseTask), version: Number(target.dataset.releaseVersion) });
    }
    function keydown(event) { if(event.target?.id==='kt-smalltalk-input'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault?.();sendSmalltalk();return;} if (event.key === 'Escape' && event.target?.closest?.('.ktr-header-notice')) { event.preventDefault?.(); closeNotice(); return; } if (event.target?.id === 'kt-release-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault?.(); act('send').catch(error => { notice = publicErrorMessage(error); draw(); }); } }
    function toggled(event) { const key = event.target?.dataset?.releasePanel; if (key) { if (event.target.open) expanded.add(key); else expanded.delete(key); } }
    host.addEventListener('click', clicked);
    host.addEventListener('input', inputChanged);
    host.addEventListener('change', suggestionChanged);
    host.addEventListener('keydown', keydown);
    host.addEventListener('toggle', toggled, true);
    const unsubscribe = controller.subscribe((state, change) => {
      if (typeof change?.decisionDraftId === 'string') {
        const id = change.decisionDraftId, value = state.decisionDrafts?.[id]?.answer || '';
        const field = Array.from(host.querySelectorAll?.('[data-release-decision]') || []).find(el => el.dataset.releaseDecision === id);
        if (field && field.value !== value) field.value = value;
        host.querySelectorAll?.('[data-release-action="answer"]').forEach(el => { if (el.dataset.releaseId === id) el.setAttribute('aria-pressed', String(value === el.dataset.releaseAnswer)); });
        updateDraftGuard(); return;
      }
      if (typeof change?.businessDraftId === 'string') {
        // Draft edits still notify autosave, without rebuilding the workflow and inputs.
        const field = Array.from(host.querySelectorAll?.('[data-business-input]') || []).find(el => el.dataset.businessInput === change.businessDraftId);
        const value = controller.getBusinessDraft(change.businessDraftId);
        if (field && field.value !== value) field.value = value;
        return;
      }
      draw(state);
    });
    draw();
    return { updateHistoryStatus, newTask: () => act('new-task'), canSwitchSession() { return !options.smalltalk?.getState().pending && !disposed && !sending && !switching && !busy.has(controller.getState().phase); }, resetDisplay() { if (disposed) return; selectedRunId = null; notice = ''; expanded.clear(); clearWorkflowPositions(); draw(undefined,false); }, getDraft: () => String(host.querySelector?.('#kt-release-input')?.value ?? draft), setDraft, subscribeDraft(fn) { draftListeners.add(fn); return () => draftListeners.delete(fn); }, canRequestDocument: (operation = 'document') => canSend(operation), requestDocument: (text, sendOptions) => send(text, null, null, sendOptions), render: draw, getSelectedRunId: () => selectedRunId, subscribeDisplay(fn) { displayListeners.add(fn); return () => displayListeners.delete(fn); }, onVisible() { draw(); }, canFocusConsultation() { return !options.smalltalk?.getState().pending && !disposed && !sending && !switching && !selectedRunId && !busy.has(controller.getState().phase); }, focusConsultation(text) { if(options.smalltalk?.getState().open)options.smalltalk.close(); const input = host.querySelector?.('#kt-release-input'); if (input && !input.value.trim()) { setDraft(text); } input?.focus?.(); }, dispose() { disposed = true; stopPlanTimer(); previousMarkup = null; overviewControls?.dispose(); displayListeners.clear(); draftListeners.clear(); unsubscribe(); host.removeEventListener?.('click', clicked); host.removeEventListener?.('input', inputChanged); host.removeEventListener?.('change', suggestionChanged); host.removeEventListener?.('keydown', keydown); host.removeEventListener?.('toggle', toggled, true); } };
  }
  const styles = `
    .ktr-workspace,.kt-release-dialog{--ktr-text:var(--kt-text,#253247);--ktr-muted:var(--kt-muted,#58677d);--ktr-line:var(--kt-line,#dbe2ec);--ktr-paper:var(--kt-paper,#fff);--ktr-soft:var(--kt-soft,#f5f7fb);--ktr-accent:var(--kt-accent,#285fbd);--ktr-primary:var(--kt-primary,#285fbd);--ktr-warning:var(--kt-warning,#805c15);--ktr-danger:var(--kt-danger,#9d3d22);--ktr-success:var(--kt-success,#24634f);color:var(--ktr-text);background:var(--ktr-paper);font:14px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;box-sizing:border-box;overflow-wrap:anywhere}
    .ktr-consult-target{padding:8px;border:1px solid var(--ktr-line);border-radius:6px;margin:8px 0;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.ktr-consult-target small{flex-basis:100%;color:var(--ktr-muted)}
    .ktr-workspace{flex:0 0 auto;width:100%;height:100%;max-width:none;min-width:0;min-height:0;margin:0;padding:10px;overflow:hidden;container:ktr-workspace / inline-size}.ktr-content{display:flex;flex-direction:column;width:100%;height:100%;max-width:none;min-width:0;min-height:0;margin:0 auto}.ktr-header{flex:none}.ktr-layout{flex:1;min-height:0;min-width:0;overflow:auto}.ktr-conversation,.ktr-current{min-width:0;min-height:0}.ktr-conversation{display:flex;flex-direction:column}.ktr-workspace .ktr-pane-title{font-size:16px;margin:0 0 12px;flex:none}.ktr-chat-log{flex:1 1 auto;min-height:180px;max-height:42dvh;overflow:auto;scrollbar-gutter:stable}.ktr-detail-pane{min-width:0;min-height:0;border-top:1px solid var(--ktr-line);padding-top:20px;margin-top:24px;display:flex;flex-direction:column}.ktr-current{min-height:0;scrollbar-gutter:stable}.ktr-pane-tools{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px;flex:none;margin-bottom:12px}.ktr-pane-tools:empty{display:none}.ktr-empty-chat{color:var(--ktr-muted)}.ktr-header-tools{display:flex;align-items:center;justify-content:flex-end;gap:12px;flex-wrap:wrap}.ktr-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.ktr-connection-status{font-size:12px;color:var(--ktr-muted);margin-right:4px}.ktr-workspace .ktr-more{margin:0;position:relative}.ktr-workspace .ktr-more>summary{font-size:12px;padding:6px 10px;border:1px solid var(--ktr-line);border-radius:6px}.ktr-more-content{position:absolute;right:0;top:calc(100% + 6px);z-index:6;min-width:190px;max-width:calc(100vw - 48px);padding:8px;border:1px solid var(--ktr-line);border-radius:8px;background:var(--ktr-paper);box-shadow:0 6px 20px #0002}.ktr-more-content button{width:100%;text-align:left}.ktr-workspace .ktr-tools button{font-size:12px;padding:6px 10px}
    .ktr-workspace *,.kt-release-dialog *{box-sizing:border-box}.ktr-workspace h2,.kt-release-dialog h2{font-size:20px;line-height:1.4;margin:0 0 14px}.ktr-workspace h3,.kt-release-dialog h3{font-size:15px;margin:20px 0 8px}.ktr-workspace p,.kt-release-dialog p{margin:8px 0 14px;white-space:pre-wrap}.ktr-workspace ul,.ktr-workspace ol{margin:8px 0 18px;padding-left:24px}.ktr-workspace li{margin:7px 0}
    .ktr-heading-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ktr-history-status{font-size:11px;color:var(--ktr-muted)}.ktr-history-status[data-release-history-state="error"],.ktr-history-status[data-release-history-state="unavailable"]{color:var(--ktr-danger)}.ktr-workspace .ktr-history-status-detail{margin:0;font-size:11px}.ktr-workspace .ktr-history-status-detail>summary{padding:0}.ktr-history-status-message{position:absolute;z-index:5;left:0;top:calc(100% - 8px);width:min(420px,100%);max-height:30dvh;overflow:auto;padding:12px;border:1px solid var(--ktr-line);border-radius:8px;background:var(--ktr-paper);box-shadow:0 6px 20px #0002}.ktr-history-status-message>p{margin:0;font-size:12px}
    .ktr-heading{min-width:0;display:flex;align-items:center;gap:4px 12px;flex-wrap:wrap}.ktr-title-line{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ktr-workspace .ktr-header-notice{margin:0;min-width:0;max-width:100%;font-size:12px;color:var(--ktr-muted)}.ktr-workspace .ktr-header-notice>summary{display:flex;align-items:center;gap:6px;padding:4px 8px;border:1px solid var(--ktr-line);border-radius:6px;cursor:pointer;list-style:none}.ktr-header-notice>summary::-webkit-details-marker{display:none}.ktr-header-notice>summary:after{content:'▾';color:var(--ktr-muted)}.ktr-header-notice[open]>summary:after{content:'▴'}.ktr-header-notice>summary [role="alert"]{color:var(--ktr-danger)}.ktr-header-notice>summary small{font-size:inherit;white-space:nowrap}
    .ktr-header-notice-body{position:absolute;z-index:5;top:calc(100% - 8px);left:0;width:min(520px,100%);max-height:35dvh;overflow:auto;padding:14px;border:1px solid var(--ktr-line);border-radius:8px;background:var(--ktr-paper);color:var(--ktr-text);box-shadow:0 6px 20px #0002;font-size:13px;overflow-wrap:anywhere}.ktr-header-notice-body section+section{border-top:1px solid var(--ktr-line);padding-top:8px}.ktr-header-notice-body .ktr-error{max-height:none;padding:0;border:0;background:transparent;margin:0 0 12px}.ktr-header-notice-body button{font-size:12px}
    .ktr-header{position:relative;display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid var(--ktr-line);padding-bottom:6px;margin-bottom:8px}.ktr-header strong{font-size:16px}.ktr-environment{display:block;font-size:12px;color:var(--ktr-muted)}.ktr-section{padding-bottom:12px}.ktr-lead{font-size:15px}.ktr-note{font-size:12px;color:var(--ktr-muted)}
    .ktr-actions,.ktr-compose-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:16px 0 8px}.ktr-compose-actions{justify-content:space-between}.ktr-workspace button,.kt-release-dialog button{font:inherit;line-height:1.4;padding:7px 12px;border:1px solid var(--ktr-line);border-radius:6px;cursor:pointer;background:var(--ktr-paper);color:var(--ktr-text);max-width:100%;overflow-wrap:anywhere}.ktr-workspace button.ktr-primary,.kt-release-dialog button.ktr-primary{color:#fff;background:var(--ktr-primary);border-color:var(--ktr-primary);font-weight:600}.ktr-workspace button:disabled,.kt-release-dialog button:disabled{opacity:.5;cursor:default}.ktr-workspace button:focus-visible,.ktr-workspace textarea:focus-visible,.ktr-workspace summary:focus-visible,.kt-release-dialog :is(button,textarea,select,summary):focus-visible{outline:3px solid #83b6fb;outline-offset:3px}
    .ktr-workspace button:hover:not(:disabled),.kt-release-dialog button:hover:not(:disabled){background:var(--ktr-soft)}.ktr-workspace button.ktr-primary:hover:not(:disabled),.kt-release-dialog button.ktr-primary:hover:not(:disabled),.kt-release-dialog [data-document-create]:hover:not(:disabled){background:#204e9c}.ktr-composer:focus-within{border-color:var(--ktr-accent)}
    .ktr-request-purpose{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px}
    .ktr-conversation-tools{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap;flex:none;margin-bottom:4px}.ktr-conversation-tools>.ktr-chat-mode{margin:0;flex:1}.ktr-conversation-tools>button{font-size:12px;padding:6px 10px}.ktr-compose-tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px;flex:none;margin:2px 0}.ktr-workspace button.ktr-entry{display:inline-flex;align-items:center;gap:7px;min-width:0;max-width:100%;padding:5px 8px;border-radius:6px;font-size:12px;line-height:1.5;text-align:left}.ktr-entry-title{font-weight:550}.ktr-entry-price{color:var(--ktr-muted);font-size:11px;white-space:nowrap}.ktr-entry-accessible{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.ktr-workspace details.ktr-entry-help{margin:0;font-size:12px;color:var(--ktr-muted)}.ktr-workspace .ktr-entry-help>summary{padding:5px 2px;white-space:nowrap}.ktr-entry-help[open]{flex-basis:100%}.ktr-entry-help dl{margin:4px 0 6px;padding:10px 12px;background:var(--ktr-soft);border:1px solid var(--ktr-line);border-radius:6px;max-height:210px;overflow:auto}.ktr-entry-help dt{font-weight:600;color:var(--ktr-text)}.ktr-entry-help dd{margin:2px 0 10px}.ktr-entry-help dd:last-child{margin-bottom:0}
    .ktr-chat-mode{display:flex;align-items:center;gap:4px;flex-wrap:wrap;flex:none;margin:0 0 12px}.ktr-workspace .ktr-chat-mode button{padding:5px 12px;border-color:transparent;border-radius:7px}.ktr-workspace .ktr-chat-mode button[aria-pressed="true"]{background:var(--ktr-soft);border-color:var(--ktr-line);color:var(--ktr-accent);font-weight:600}.ktr-chat-mode .ktr-note{margin:0 0 0 8px;font-size:12px}
    .ktr-business-consultation{overflow-wrap:anywhere}.ktr-business-consultation textarea{display:block;width:100%;box-sizing:border-box;min-height:70px;resize:vertical;color:var(--ktr-text);background:var(--ktr-paper);border:1px solid var(--ktr-line);border-radius:6px;padding:8px;font:inherit}.ktr-business-consultation fieldset{min-width:0;margin:14px 0;padding:10px;border:1px solid var(--ktr-line);border-radius:6px}.ktr-business-consultation legend{max-width:100%;font-weight:600}.ktr-business-consultation button{margin:4px 4px 4px 0}.ktr-business-consultation pre{white-space:pre-wrap;max-height:260px;overflow:auto}
    .ktr-composer{flex:none;margin:4px 0 0;padding:6px;border:1px solid var(--kt-input-line,#c2cddd);border-radius:12px;background:var(--ktr-paper)}.ktr-composer label{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.ktr-composer textarea{display:block;width:100%;min-height:112px;max-height:max(112px,42dvh);resize:vertical;padding:6px;font:inherit;border:0;border-radius:5px;color:var(--ktr-text);background:var(--ktr-paper)}.ktr-composer .ktr-compose-actions{margin:2px 0 0;gap:6px}.ktr-composer .ktr-compose-actions button{padding:5px 14px}.ktr-confirmations,.ktr-question,.ktr-notice{padding:14px 16px;border:1px solid var(--ktr-line);border-radius:7px;background:var(--ktr-soft);margin:16px 0}.ktr-confirmations h3,.ktr-question h3{margin-top:0}.ktr-error{max-height:24dvh;overflow:auto;padding:12px 16px;border-left:3px solid var(--ktr-danger);background:color-mix(in srgb,var(--ktr-danger) 9%,var(--ktr-paper));color:var(--ktr-danger)}.ktr-reasons{color:var(--ktr-danger)}.ktr-progress{padding:0 0 24px}
    .ktr-support{border-top:1px solid var(--ktr-line);margin-top:22px;padding-top:10px}.ktr-workspace .ktr-support-heading{display:none;font-size:15px;margin:0 0 12px;color:var(--ktr-muted)}.ktr-workspace details,.kt-release-dialog details{margin:8px 0}.ktr-workspace summary,.kt-release-dialog summary{cursor:pointer;padding:9px 0;color:var(--ktr-muted)}.ktr-workspace details[open]>summary,.kt-release-dialog details[open]>summary{font-weight:600;color:var(--ktr-text)}.ktr-workspace .ktr-messages{list-style:none;padding:0 8px 0 0;margin:0;display:flex;flex-direction:column;gap:20px}.ktr-workspace .ktr-message{max-width:94%;margin:0;padding:10px 12px;align-self:flex-start}.ktr-workspace .ktr-message.ktr-user{align-self:flex-end;padding:12px 16px;background:color-mix(in srgb,var(--ktr-accent) 9%,var(--ktr-paper));border-radius:14px 14px 4px 14px}.ktr-message p{margin:6px 0 0;line-height:1.75}.ktr-speaker{font-size:12px;font-weight:600;color:var(--ktr-muted)}.ktr-code{padding:12px 0 20px}.ktr-code pre,.ktr-setting-values,.ktr-fact-value{white-space:pre-wrap;word-break:break-word;font:12px/1.6 ui-monospace,monospace;background:var(--ktr-soft);border:1px solid var(--ktr-line);border-radius:6px;padding:14px}
    .kt-release-dialog{width:min(640px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);padding:24px;margin:auto;border:1px solid var(--ktr-line);border-radius:10px;overflow:auto;overscroll-behavior:contain}.kt-release-dialog.ktr-dialog-wide{width:min(960px,calc(100vw - 32px))}.kt-release-dialog::backdrop{background:rgba(15,23,42,.38)}.ktr-dialog-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:16px}.kt-release-dialog .ktr-dialog-header h2{font-size:20px;margin:0}.kt-release-dialog [data-close]{flex:none;white-space:nowrap}.kt-release-dialog :is(textarea,select){font:inherit;max-width:100%;min-width:0;padding:9px 10px;border:1px solid var(--kt-input-line,#c2cddd);border-radius:6px;color:var(--ktr-text);background:var(--ktr-paper)}.kt-release-dialog textarea{width:100%}.kt-release-dialog pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%}
    .ktr-template-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:10px;border:0;padding:0;margin:20px 0}.ktr-template-grid legend{font-weight:650;margin-bottom:10px}.kt-release-dialog .ktr-template-choice{display:flex;align-items:flex-start;gap:10px;padding:14px;margin:0;border:1px solid var(--ktr-line);border-radius:8px;cursor:pointer;background:var(--ktr-paper)}.ktr-template-choice:has(input:checked){border-color:var(--ktr-accent);background:var(--ktr-soft)}.ktr-template-choice input{flex:none;margin:4px 0;width:auto}.ktr-template-choice strong{display:block;margin-bottom:5px}.ktr-template-choice small{display:block;line-height:1.6;color:var(--ktr-muted)}.kt-release-dialog [data-document-create]{margin:12px 0;padding:10px 20px;color:#fff;background:var(--ktr-primary);border:1px solid var(--ktr-primary);border-radius:6px}.kt-release-dialog [data-document-create]:disabled{opacity:.5;cursor:not-allowed}.kt-release-dialog [data-offline-materials]{border-top:1px solid var(--ktr-line);padding-top:16px;margin-top:16px}.kt-release-dialog [data-document-status]{font-size:13px;color:var(--ktr-muted)}
    .ktr-question textarea{display:block;width:100%;min-height:64px;resize:vertical;padding:8px;font:inherit;border:1px solid var(--ktr-line);border-radius:6px;color:var(--ktr-text);background:var(--ktr-paper)}.ktr-question button[aria-pressed="true"]{border-color:var(--ktr-accent);background:var(--ktr-paper);color:var(--ktr-accent);font-weight:600}
    .ktr-suggestion-choices{display:grid;gap:8px;margin:12px 0}.ktr-suggestion-choice{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border:1px solid var(--ktr-line);border-radius:8px;cursor:pointer;background:var(--ktr-paper)}.ktr-suggestion-choice:has(input:checked){border-color:var(--ktr-accent);background:var(--ktr-soft)}.ktr-suggestion-choice:has(input:disabled){cursor:default}.ktr-suggestion-choice input{flex:none;width:18px;height:18px;margin:3px 0;accent-color:var(--ktr-accent)}.ktr-suggestion-choice span{min-width:0;overflow-wrap:anywhere}.ktr-suggestion-choice input:focus-visible{outline:3px solid #83b6fb;outline-offset:3px}
    .ktr-document-navigation{margin:0 0 18px}.ktr-document-tabs{display:flex;gap:8px;flex-wrap:wrap}.ktr-workspace .ktr-document-tabs button[aria-pressed="true"]{border-color:var(--ktr-accent);background:color-mix(in srgb,var(--ktr-accent) 9%,var(--ktr-paper));color:var(--ktr-accent);font-weight:650}.ktr-document-navigation>details>ul{list-style:none;padding:0}.ktr-explanation-section{margin:24px 0;padding-bottom:8px}.ktr-explanation-section>h3{font-size:18px}.ktr-explanation-unknowns{border-left:3px solid var(--ktr-warning);padding:4px 16px;background:color-mix(in srgb,var(--ktr-warning) 9%,var(--ktr-paper))}.ktr-table-scroll{max-width:100%;overflow:auto;margin:16px 0}.ktr-table-scroll:focus-visible{outline:3px solid #83b6fb;outline-offset:2px}.ktr-explanation table,#kt-toolkit .ktr-explanation table{width:100%;min-width:360px;border-collapse:collapse;font-size:13px}.ktr-explanation th,.ktr-explanation td,#kt-toolkit .ktr-explanation th,#kt-toolkit .ktr-explanation td{text-align:left;vertical-align:top;border:1px solid var(--ktr-line);padding:9px 10px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--ktr-paper);color:var(--ktr-text);position:static;top:auto}.ktr-explanation th,#kt-toolkit .ktr-explanation th{background:var(--ktr-soft);font-weight:650}[data-release-stage="explanation"] .ktr-stage-header{background:color-mix(in srgb,var(--ktr-success) 9%,var(--ktr-paper));color:var(--ktr-success)}
    /* Workflow diagrams use acquired transitions, independently of AI stage order. */
    .ktr-workflow-process{padding:16px;border:1px solid var(--ktr-line);border-radius:10px;background:var(--ktr-soft)}.ktr-workflow-process>h3{margin-top:0}.ktr-workflow-process[data-process-status="disabled"]{border-left:4px solid var(--ktr-warning)}
    .ktr-workflow-diagram{margin:16px 0}.ktr-workflow-diagram-toolbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px;font-size:12px;color:var(--ktr-muted)}.ktr-workflow-diagram-toolbar label{display:flex;align-items:center;gap:8px;color:var(--ktr-text)}.ktr-workflow-diagram-toolbar select{font:inherit;color:var(--ktr-text);background:var(--ktr-paper);border:1px solid var(--ktr-line);border-radius:5px;padding:4px 8px}
    .ktr-workflow-diagram-scroll{max-width:100%;max-height:480px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;border:1px solid var(--ktr-line);border-radius:8px;background:var(--ktr-paper)}.ktr-workflow-diagram-scroll:focus-visible{outline:3px solid var(--ktr-accent);outline-offset:2px}.ktr-workflow-diagram-svg{display:block;max-width:none;flex:none;font-family:inherit;color:var(--ktr-text)}
    .ktr-workflow-diagram-node rect{fill:var(--ktr-paper);stroke:var(--ktr-accent);stroke-width:1.5}.ktr-workflow-diagram-node text{fill:var(--ktr-text);font-size:13px}.ktr-workflow-diagram-node:hover rect,.ktr-workflow-diagram-node a:focus-visible rect{fill:var(--ktr-soft);stroke-width:3}.ktr-workflow-diagram-node a:focus-visible{outline:none}.ktr-workflow-diagram-missing rect{stroke:var(--ktr-warning);stroke-dasharray:5 3}
    .ktr-workflow-diagram-edge>path{fill:none;stroke:var(--ktr-muted);stroke-width:1.4}.ktr-workflow-diagram-edge rect{fill:var(--ktr-paper);stroke:none}.ktr-workflow-diagram-svg marker path{fill:var(--ktr-muted)}.ktr-workflow-diagram-edge text{fill:var(--ktr-text);font-size:12px;paint-order:stroke;stroke:var(--ktr-paper);stroke-width:5px;stroke-linejoin:round}.ktr-workflow-diagram-svg a{cursor:pointer}.ktr-workflow-diagram-svg a:focus-visible .ktr-workflow-diagram-edge text{fill:var(--ktr-accent);text-decoration:underline}
    .ktr-workflow-stage{scroll-margin-top:16px;border-top:1px solid var(--ktr-line);padding-top:14px}.ktr-workflow-stage:target,[data-business-evidence]:target,.ktr-workflow-selected{outline:3px solid var(--ktr-accent);outline-offset:5px;border-radius:4px}.ktr-workflow-stage>h4:first-child{font-size:18px}.ktr-workflow-stage h4{margin-bottom:8px}.ktr-workflow-notification{padding:10px 14px;margin:10px 0;background:var(--ktr-soft);border-radius:7px}.ktr-workflow-notification p:last-child{margin-bottom:0}
    .ktr-workflow-overview{margin:16px 0 24px;padding:16px;border:1px solid var(--ktr-line);border-radius:10px;background:var(--ktr-soft);scroll-margin-top:12px;min-width:0}.ktr-workflow-overview>h3{margin-top:0}.ktr-workflow-overview p:last-child{margin-bottom:0}.ktr-workflow-overview a{color:var(--ktr-accent)}.ktr-workflow-overview-canvas{overflow:auto;max-height:400px;min-width:0;background:var(--ktr-paper);border-radius:8px}.ktr-workflow-overview-svg{display:block;max-width:none;height:auto;margin:0;font-family:inherit}.ktr-workflow-overview-svg marker path{fill:context-stroke}.ktr-workflow-overview-edge>path{fill:none;stroke:var(--ktr-muted);stroke-width:.8;opacity:.45;vector-effect:non-scaling-stroke}.ktr-workflow-overview-node rect{fill:var(--ktr-paper);stroke:var(--ktr-accent);stroke-width:1.5}.ktr-workflow-overview-node text{fill:var(--ktr-text);font-size:14px;text-anchor:middle}.ktr-workflow-overview-node a:hover rect,.ktr-workflow-overview-node a:focus-visible rect{fill:var(--ktr-soft);stroke-width:3}.ktr-workflow-overview-node a:focus-visible{outline:none}.ktr-workflow-overview-missing rect{stroke:var(--ktr-warning);stroke-dasharray:5 3}.ktr-workflow-overview-map{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px}.ktr-workflow-overview a.ktr-workflow-overview-stage{display:flex;flex-direction:column;justify-content:center;gap:8px;padding:15px 12px;border:1px solid var(--ktr-accent);border-radius:8px;background:var(--ktr-paper);color:var(--ktr-text);text-align:center;text-decoration:none;overflow-wrap:anywhere}.ktr-workflow-overview-stage span{font-size:11px;color:var(--ktr-muted)}.ktr-workflow-overview-stage strong{font-size:14px}.ktr-workflow-overview a.ktr-workflow-overview-stage:hover{background:var(--ktr-soft)}.ktr-workflow-overview-unlinked{margin-top:12px}.ktr-workflow-back{display:block;margin-top:12px;font-size:12px}
    .ktr-workflow-overview-toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}.ktr-workflow-overview-toolbar label{display:flex;gap:6px;align-items:center;max-width:100%;font-size:12px}.ktr-workflow-overview-toolbar select{max-width:min(100%,300px);min-width:0}.ktr-workflow-overview-toolbar button{font-size:12px}.ktr-workflow-overview-node rect{vector-effect:non-scaling-stroke;stroke-width:.9}.ktr-workflow-overview-node a{cursor:pointer}.ktr-workflow-overview-node[data-workflow-focus="selected"] rect{fill:var(--ktr-soft);stroke:var(--ktr-accent);stroke-width:2.4}.ktr-workflow-overview-node[data-workflow-focus="previous"] rect{stroke:var(--ktr-success);stroke-width:1.8}.ktr-workflow-overview-node[data-workflow-focus="next"] rect,.ktr-workflow-overview-node[data-workflow-focus="both"] rect{stroke:var(--ktr-accent);stroke-width:1.8}.ktr-workflow-overview-node[data-workflow-focus="unrelated"]{opacity:.35}.ktr-workflow-overview-edge[data-workflow-focus="incoming"]>path{stroke:var(--ktr-success);stroke-width:2;opacity:1}.ktr-workflow-overview-edge[data-workflow-focus="outgoing"]>path,.ktr-workflow-overview-edge[data-workflow-focus="both"]>path{stroke:var(--ktr-accent);stroke-width:2;opacity:1}.ktr-workflow-overview-edge[data-workflow-focus="unrelated"]>path{opacity:.1}.ktr-workflow-overview-selection{margin-top:10px;font-size:12px}.ktr-workflow-focus-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:8px 0}.ktr-workflow-focus-heading a{white-space:nowrap}.ktr-workflow-neighbors{display:grid;grid-template-columns:4em minmax(0,1fr);gap:8px;margin:8px 0}.ktr-workflow-neighbors>span{display:flex;gap:6px;flex-wrap:wrap;max-height:112px;overflow:auto}.ktr-workflow-neighbors button{font-size:12px;text-align:left;overflow-wrap:anywhere;max-width:100%;padding:4px 8px}.ktr-workflow-overview-canvas[data-workflow-overview-mode="fit"]{overflow:hidden;max-height:360px}.ktr-workflow-overview-toolbar+ .ktr-workflow-overview-canvas{margin-top:8px}
    .ktr-workflow-overview-selection{container-type:inline-size}.ktr-workflow-focus-heading{font-size:14px}.ktr-workflow-focus-heading>span{font-size:12px;color:var(--ktr-muted)}.ktr-workflow-focus-flow{display:grid;grid-template-columns:minmax(0,1fr) 18px minmax(0,1.1fr) 18px minmax(0,1fr);align-items:center;gap:6px}.ktr-workflow-focus-flow .ktr-workflow-neighbors{display:block;min-width:0;margin:0;align-self:start}.ktr-workflow-focus-flow .ktr-workflow-neighbors>strong,.ktr-workflow-focus-current>strong{display:block;margin:8px 0;font-size:13px}.ktr-workflow-focus-flow .ktr-workflow-neighbors>span{display:flex;flex-direction:column;flex-wrap:nowrap;max-height:240px;overflow:auto;padding:2px}.ktr-workflow-focus-flow .ktr-workflow-neighbors button{box-sizing:border-box;margin:0;min-width:0;flex-shrink:0;width:100%;min-height:64px;padding:12px;font-size:14px;line-height:1.6;white-space:normal;background:var(--ktr-paper);color:var(--ktr-text);border:1px solid var(--ktr-line);border-radius:8px}.ktr-workflow-focus-current{min-width:0;align-self:start}.ktr-workflow-focus-current>div{min-height:100px;display:flex;flex-direction:column;gap:14px;border:2px solid var(--ktr-accent);border-radius:8px;background:var(--ktr-soft);padding:12px;font-size:15px;line-height:1.6;overflow-wrap:anywhere}.ktr-workflow-focus-current a{font-size:13px}.ktr-workflow-focus-arrow{color:var(--ktr-accent);font-size:23px;text-align:center}.ktr-workflow-focus-arrow::before{content:'→'}@container (max-width:480px){.ktr-workflow-focus-flow{grid-template-columns:minmax(0,1fr)}.ktr-workflow-focus-arrow::before{content:'↓'}.ktr-workflow-focus-flow .ktr-workflow-neighbors>span{max-height:190px}.ktr-workflow-focus-current>div{min-height:0}}
    .ktr-workflow-overview-canvas{height:420px;max-height:60vh;min-height:260px;touch-action:none;cursor:grab;overscroll-behavior:contain;scrollbar-gutter:stable;border:1px solid var(--ktr-line)}.ktr-workflow-overview-canvas:active{cursor:grabbing}.ktr-workflow-overview-canvas:focus-visible{outline:2px solid var(--ktr-accent)}.ktr-workflow-minimap-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:10px 0;font-size:12px}.ktr-workflow-minimap-row p{margin:4px 0}.ktr-workflow-minimap{display:block;width:280px;max-width:100%;height:90px;border:1px solid var(--ktr-line);background:var(--ktr-paper);touch-action:none;cursor:crosshair}.ktr-workflow-minimap>path{fill:none;stroke:var(--ktr-muted);stroke-width:1;vector-effect:non-scaling-stroke}.ktr-workflow-minimap>rect{fill:var(--ktr-soft);stroke:var(--ktr-muted);stroke-width:.5;vector-effect:non-scaling-stroke}.ktr-workflow-minimap>rect[data-workflow-focus="selected"]{fill:var(--ktr-accent)}.ktr-workflow-minimap>rect[data-workflow-map-viewport]{fill:color-mix(in srgb,var(--ktr-accent) 16%,transparent);stroke:var(--ktr-accent);stroke-width:2;vector-effect:non-scaling-stroke;pointer-events:none}.ktr-workflow-pan-controls{display:inline-flex;gap:4px}.ktr-workflow-overview-graph[data-workflow-expanded="true"]{position:fixed;inset:16px;z-index:10010;background:var(--ktr-paper);padding:16px;border:2px solid var(--ktr-accent);border-radius:10px;overflow:auto;box-shadow:0 8px 40px #0005}.ktr-workflow-overview-graph[data-workflow-expanded="true"] .ktr-workflow-overview-canvas{height:calc(100dvh - 300px);max-height:none}.ktr-workflow-overview-graph[data-workflow-expanded="true"] .ktr-workflow-overview-selection{max-width:1000px}
    .ktr-workflow-cards{display:grid;gap:16px;min-width:0}.ktr-workflow-card.ktr-workflow-stage{margin:0;padding:16px;border:1px solid var(--ktr-line);border-radius:10px;background:var(--ktr-paper);min-width:0;overflow-wrap:anywhere}.ktr-workflow-card>header{margin-bottom:12px}.ktr-workflow-card>header>h4{font-size:18px;margin:5px 0 8px}.ktr-workflow-card a{color:var(--ktr-accent)}.ktr-workflow-card a:focus-visible,.ktr-workflow-overview a:focus-visible{outline:2px solid var(--ktr-accent);outline-offset:2px}.ktr-workflow-card-kind{font-size:11px;color:var(--ktr-muted)}.ktr-workflow-card>header>p{margin:0;font-size:13px}.ktr-workflow-card>details{border-top:1px solid var(--ktr-line);margin:10px 0 0;padding-top:6px}.ktr-workflow-card>details>summary{font-size:12px}.ktr-workflow-card>button{margin-top:12px}
    .ktr-workflow-card-rows{margin:0;font-size:13px}.ktr-workflow-card-row{display:grid;grid-template-columns:96px minmax(0,1fr);gap:12px;padding:12px 0;border-top:1px solid var(--ktr-line)}.ktr-workflow-card-row>dt{font-weight:600;color:var(--ktr-muted)}.ktr-workflow-card-row>dd{margin:0;min-width:0}.ktr-workflow-card-row p,.ktr-workflow-card-facts p{margin:0 0 8px}.ktr-workflow-card-row p:last-child,.ktr-workflow-card-facts p:last-child{margin-bottom:0}.ktr-workflow-card-row ul{margin:0;padding-left:18px}.ktr-workflow-card-row li{margin:0 0 10px}.ktr-workflow-card-row li:last-child{margin-bottom:0}.ktr-workflow-citation{display:block;margin-top:5px;font-size:11px;color:var(--ktr-muted);overflow-wrap:anywhere}.ktr-workflow-card-row .ktr-workflow-notification{padding:0;margin:0 0 12px;background:transparent}.ktr-workflow-card-row .ktr-workflow-notification:last-child{margin-bottom:0}
    .ktr-workflow-card-facts{background:var(--ktr-soft);border-radius:7px;padding:12px;margin:12px 0;font-size:12px}.ktr-workflow-card-facts h5{font-size:12px;margin:0 0 8px}.ktr-workflow-card-facts h5:not(:first-child){margin-top:12px}.ktr-workflow-card-facts ul{padding-left:18px;margin:8px 0}.ktr-workflow-card-facts li{margin:8px 0}.ktr-workflow-reference{margin:20px 0;border-top:1px solid var(--ktr-line);padding-top:12px}.ktr-workflow-reference>summary,.ktr-workflow-unassigned>summary{font-size:13px}.ktr-workflow-reference .ktr-workflow-process{margin:12px 0 0}.ktr-workflow-card .ktr-fact-value{max-width:100%;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
    @container ktr-workspace (max-width:560px){.ktr-workflow-card.ktr-workflow-stage{padding:12px}.ktr-workflow-card-row{grid-template-columns:minmax(0,1fr);gap:6px}}
    .ktr-business-consultation-scope{padding:8px 12px;background:var(--ktr-soft);border-radius:6px;font-size:13px}.ktr-business-question{border-top:1px solid var(--ktr-line)}.ktr-business-questions>summary,.ktr-business-source>summary,.ktr-business-inventory>summary{font-size:13px}.ktr-business-unverified{font-size:12px;color:var(--ktr-muted)}
    .ktr-stage-header{display:flex;align-items:center;gap:8px;margin-bottom:16px;padding:9px 12px;border-radius:6px;background:var(--ktr-soft);color:var(--ktr-muted);font-weight:650;font-size:13px}.ktr-stage-icon{display:grid;place-items:center;width:22px;height:22px;flex:none;border-radius:5px;background:var(--ktr-paper);font-size:13px}
    [data-release-stage="proposal"] .ktr-stage-header{background:color-mix(in srgb,var(--ktr-accent) 9%,var(--ktr-paper));color:var(--ktr-accent)}[data-release-stage="review"] .ktr-stage-header{background:color-mix(in srgb,var(--ktr-warning) 9%,var(--ktr-paper));color:var(--ktr-warning)}[data-release-stage="result"] .ktr-stage-header{background:color-mix(in srgb,var(--ktr-success) 9%,var(--ktr-paper));color:var(--ktr-success)}[data-release-stage="attention"] .ktr-stage-header{background:color-mix(in srgb,var(--ktr-danger) 9%,var(--ktr-paper));color:var(--ktr-danger)}
    [data-release-stage="proposal"]>.ktr-section>ul:first-of-type{list-style:none;padding:0;counter-reset:proposal}.ktr-current[data-release-stage="proposal"]>.ktr-section>ul:first-of-type>li{counter-increment:proposal;padding:14px 16px 14px 46px;position:relative;border:1px solid var(--ktr-line);border-radius:6px;background:var(--ktr-paper);margin:10px 0}.ktr-current[data-release-stage="proposal"]>.ktr-section>ul:first-of-type>li::before{content:counter(proposal);position:absolute;left:16px;top:14px;font-weight:700;color:var(--ktr-accent)}
    [data-release-stage="review"] .ktr-changes{list-style:none;padding:0;border-left:3px solid var(--ktr-warning)}.ktr-current[data-release-stage="review"] .ktr-changes>li{margin:0;padding:14px 16px;border-bottom:1px solid var(--ktr-line)}.ktr-changes p:last-child{margin-bottom:0}
    .ktr-working-heading{display:flex;align-items:center;gap:14px}.ktr-working-heading h2{margin:0}.ktr-progress{padding:18px;border:1px solid var(--ktr-line);border-radius:8px;background:var(--ktr-soft);margin-bottom:18px}.ktr-progress>p{margin-top:16px}.ktr-chat-pending{display:flex;align-items:center;gap:12px;padding:18px 12px;color:var(--ktr-muted);font-size:13px}
    .ktr-activity{display:inline-flex;align-items:center;gap:5px;min-height:22px;flex:none}.ktr-activity i{display:block;width:7px;height:7px;border-radius:50%;background:var(--ktr-accent);animation:ktr-pulse 1.4s ease-in-out infinite}.ktr-activity i:nth-child(2){animation-delay:.18s}.ktr-activity i:nth-child(3){animation-delay:.36s}@keyframes ktr-pulse{0%,70%,100%{opacity:.35;transform:translateY(0)}35%{opacity:1;transform:translateY(-4px)}}@media(prefers-reduced-motion:reduce){.ktr-activity i{animation:none;opacity:1}}
    @container ktr-workspace (min-width:960px){.ktr-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);grid-template-rows:minmax(0,1fr);gap:24px;overflow:hidden}.ktr-chat-log{min-height:0;max-height:none;overscroll-behavior:contain}.ktr-conversation{overflow:hidden}.ktr-detail-pane{border-top:0;border-left:1px solid var(--ktr-line);padding:0 0 0 24px;margin:0;overflow:hidden}.ktr-current{flex:1;overflow:auto;padding-right:8px}}
    .ktr-code-slot{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;overflow:hidden}.ktr-code-slot[hidden]{display:none}.ktr-code-open .ktr-current{display:none}.ktr-code-progress{display:flex;flex:none;gap:10px;align-items:center;flex-wrap:wrap;max-height:30%;overflow:auto;padding:10px;margin-bottom:8px;background:var(--ktr-soft);border-radius:6px}.ktr-code-progress>span:not(.ktr-activity){flex:1;min-width:120px;font-size:13px}
    .ktr-code-attention{flex:none;margin-bottom:12px;padding:12px;border-left:3px solid var(--ktr-warning);border-radius:4px;background:color-mix(in srgb,var(--ktr-warning) 9%,var(--ktr-paper))}.ktr-code-attention>p{margin:0 0 8px}
    @container ktr-workspace (max-width:959px){.ktr-code-slot{flex:none;height:70dvh;min-height:420px}}
    @container ktr-workspace (max-width:560px){.ktr-workspace .ktr-more{position:static}.ktr-more-content{left:0;right:0;top:100%;min-width:0;max-width:none}}
    @media(max-height:700px){@container ktr-workspace (max-width:959px){.ktr-content{overflow:auto}.ktr-layout{flex:none;overflow:visible}}}
    @media(max-width:560px){.ktr-workspace{padding:14px}.ktr-header{gap:8px;align-items:flex-start;flex-direction:column}.ktr-header-tools{justify-content:flex-start;gap:8px}.ktr-workspace h2{font-size:19px}.ktr-actions .ktr-primary{width:100%}.ktr-compose-actions{align-items:flex-end}.kt-release-dialog{padding:16px}.ktr-dialog-header{gap:8px}.kt-release-dialog .ktr-dialog-header h2{font-size:18px}.kt-release-dialog label{display:block;margin:8px 0}.kt-release-dialog label>select{display:block;width:100%;margin-top:4px}}
  `;
  return { create, usageHtml, usageDetailsHtml, render, escape: esc, explanationMarkdown };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { KTReleaseView };
