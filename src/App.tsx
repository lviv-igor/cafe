import { useCallback, useEffect, useState } from 'react'
import { menu } from './data/menu'
import { emptyOrderState, loadOfflineDraft, supabaseOrderService } from './services/orderService'
import type { OrderState } from './types'
import { assetUrl, deadline, downloadCsv, menuTotal, total, ukrainianDumplingWord } from './utils'

type Tab = 'menu' | 'table'

function countdownText(milliseconds: number) {
  if (milliseconds <= 0) return '00 дн · 00 год · 00 хв · 00 с'
  const seconds = Math.floor(milliseconds / 1000)
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = seconds % 60
  return `${String(days).padStart(2, '0')} дн · ${String(hours).padStart(2, '0')} год · ${String(minutes).padStart(2, '0')} хв · ${String(remainder).padStart(2, '0')} с`
}

function App() {
  const [state, setState] = useState<OrderState>(emptyOrderState)
  const [tab, setTab] = useState<Tab>('menu')
  const [sheet, setSheet] = useState(false)
  const [cancelPrompt, setCancelPrompt] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [backendReady, setBackendReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [remaining, setRemaining] = useState(() => deadline.getTime() - Date.now())
  const [logoAvailable, setLogoAvailable] = useState(true)
  const closed = now >= deadline.getTime()
  const confirmedCount = total(state.totals)
  const ownCount = total(state.ownOrder)
  const draftCount = total(state.draft)

  const refresh = useCallback(async () => {
    const updated = await supabaseOrderService.refresh()
    setState((current) => ({ ...updated, draft: current.draft }))
  }, [])

  useEffect(() => {
    let active = true
    let unsubscribe = () => {}
    void supabaseOrderService.initialize()
      .then((initial) => {
        if (!active) return
        setState(initial)
        setErrorMessage('')
        setBackendReady(true)
      })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Не вдалося підключитися до Supabase.'
        setState((current) => ({ ...current, draft: loadOfflineDraft() }))
        setErrorMessage(message)
      })
      .finally(() => { if (active) setLoading(false) })

    return () => {
      active = false
      unsubscribe()
    }
  }, [refresh])

  useEffect(() => {
    if (!backendReady) return
    let active = true
    let unsubscribe = () => {}
    try {
      unsubscribe = supabaseOrderService.subscribe((updated) => {
        if (active) {
          setState((current) => ({ ...updated, draft: current.draft }))
          setErrorMessage('')
        }
      })
    } catch (error) {
      if (error instanceof Error) setErrorMessage(error.message)
    }
    const poll = window.setInterval(() => {
      void refresh().then(() => setErrorMessage('')).catch((error: unknown) => {
        if (active && error instanceof Error) setErrorMessage(error.message)
      })
    }, 15000)
    return () => {
      active = false
      window.clearInterval(poll)
      unsubscribe()
    }
  }, [backendReady, refresh])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNow(current)
      setRemaining(deadline.getTime() - current)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (closed) {
      setTab('table')
      setSheet(false)
      setCancelPrompt(false)
      setSavedNotice(false)
    }
  }, [closed])

  function updateDraft(id: string, delta: number) {
    if (closed || saving) return
    const quantity = Math.max(0, (state.draft[id] ?? 0) + delta)
    const next = { ...state.draft, [id]: quantity }
    setState((current) => ({ ...current, draft: next }))
    supabaseOrderService.setDraft(next)
  }

  async function saveOrder() {
    if (closed || draftCount === 0 || saving) return
    setSaving(true)
    setErrorMessage('')
    try {
      const updated = await supabaseOrderService.saveOrder(state.draft)
      setState(updated)
      setSavedNotice(true)
      setTab('table')
      setSheet(false)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не вдалося зберегти порцію.'
      setErrorMessage(message)
      if (message.includes('Замовлення закрито')) {
        setNow(deadline.getTime())
        setRemaining(0)
        void refresh().catch(() => undefined)
      }
    } finally {
      setSaving(false)
    }
  }

  async function cancelOrder() {
    if (closed || saving) return
    setSaving(true)
    setErrorMessage('')
    try {
      const updated = await supabaseOrderService.deleteOrder()
      setState(updated)
      setSavedNotice(false)
      setCancelPrompt(false)
      setSheet(false)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не вдалося скасувати порцію.'
      setErrorMessage(message)
      if (message.includes('Замовлення закрито')) {
        setNow(deadline.getTime())
        setRemaining(0)
      }
    } finally {
      setSaving(false)
    }
  }

  async function retryConnection() {
    setErrorMessage('')
    setLoading(true)
    try {
      const updated = await supabaseOrderService.initialize()
      setState(updated)
      setBackendReady(true)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Не вдалося підключитися до Supabase.')
    } finally {
      setLoading(false)
    }
  }

  const lockedByServer = closed || errorMessage.includes('Замовлення закрито')

  return (
    <main className="app-shell">
      <header className="brandbar">
        {logoAvailable ? <img className="brand-logo" src={assetUrl('images/fuse-cafe-logo.webp')} alt="FUSE CAFÉ" onError={() => setLogoAvailable(false)} /> : <span className="brand-wordmark" aria-label="FUSE CAFÉ">FUSE<br />CAFÉ</span>}
        <div className="brand-copy"><span className="eyebrow">РАЗОМ СМАЧНІШЕ</span><p>спільне замовлення вареників</p></div>
        <span className="brand-spark" aria-hidden="true">✳</span>
      </header>

      {lockedByServer && <div className="closed-banner" role="status">Замовлення закрито. Побачимось на Фюзі!</div>}
      {errorMessage && !lockedByServer && <div className="error-banner" role="alert"><span>{errorMessage}</span><button onClick={retryConnection} disabled={loading}>{loading ? 'Підключення…' : 'Спробувати ще раз'}</button></div>}

      <section className="hero">
        <span className="hero-label">FUSE CAFÉ · СПІЛЬНИЙ СТІЛ</span>
        <h1>Які вареники<br />тобі <span>взяти?</span></h1>
        <p className="hero-intro">Фюз пригощає!  Обери, яких вареників і скільки тобі взяти, щоб ми знали, що купити</p>
        <div className="deadline-card">
          <div className="timer-head"><span className="timer-dot" />{lockedByServer ? 'ЧАС ЗАМОВЛЕННЯ МИНУВ' : 'ДО ЗАКРИТТЯ ЗАМОВЛЕННЯ'}</div>
          <div className="countdown" aria-live="off">{countdownText(remaining)}</div>
          <div className="deadline-caption">До четверга, 10 грудня, 16:00 за Києвом</div>
          <svg className="wave" viewBox="0 0 360 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 13 C24 13 24 3 48 3 S72 21 96 21 120 3 144 3 168 21 192 21 216 3 240 3 264 21 288 21 312 3 336 3 348 13 360 13" /></svg>
        </div>
      </section>

      <section className="table-summary" aria-live="polite">
        <span className="summary-icon" aria-hidden="true">🥟</span>
        <div><span className="summary-kicker">СПІЛЬНИЙ СТІЛ</span><p>{confirmedCount === 0 ? 'Спільний стіл поки порожній. Додай свою порцію!' : <>На спільному столі вже <strong>{confirmedCount} {ukrainianDumplingWord(confirmedCount)}</strong></>}</p></div>
        {confirmedCount > 0 && <span className="summary-count">{confirmedCount}<small> шт.</small></span>}
      </section>

      <nav className="tabs" aria-label="Розділи замовлення">
        <button className={tab === 'menu' ? 'tab active' : 'tab'} onClick={() => setTab('menu')}>Меню</button>
        <button className={tab === 'table' ? 'tab active' : 'tab'} onClick={() => setTab('table')}>Спільний стіл{confirmedCount > 0 && <span className="tab-count">{confirmedCount}</span>}</button>
      </nav>

      {tab === 'menu' ? <section className="menu-section">
        <div className="section-title"><div><span className="section-kicker">СЬОГОДНІ В МЕНЮ</span><h2>Обирай начинку</h2></div><span className="menu-number">06 ПОЗИЦІЙ</span></div>
        <div className="menu-grid">{menu.map((item, index) => {
          const mine = menuTotal(state.draft, item.id)
          const onTable = menuTotal(state.totals, item.id)
          return <article className="menu-card" key={item.id}>
            <div className="food-art"><img src={assetUrl(item.image)} alt={item.name} /><span className="food-index">0{index + 1}</span></div>
            <div className="food-info"><h3>{item.name}</h3>
              <div className="quantity-line"><span className="mine-label">Мені:</span><div className="stepper"><button aria-label={`Зменшити ${item.name}`} disabled={lockedByServer || saving || mine === 0} onClick={() => updateDraft(item.id, -1)}>−</button><output aria-label={`Моя кількість: ${mine}`}>{mine}</output><button aria-label={`Додати ${item.name}`} disabled={lockedByServer || saving} onClick={() => updateDraft(item.id, 1)}>+</button></div><span className="unit-label">шт.</span></div>
              <p className="table-qty">На спільному столі: <strong>{onTable} шт.</strong></p>
            </div>
          </article>
        })}</div>
      </section> : <section className="table-section">
        <div className="section-title"><div><span className="section-kicker">РАЗОМ СМАЧНІШЕ</span><h2>Спільний стіл</h2></div><span className="table-badge">{confirmedCount} ШТ.</span></div>
        <p className="table-intro">Усе, що візьмемо разом. Обери порцію в меню — вона з’явиться тут після збереження.</p>
        {savedNotice && <div className="saved-notice" role="status"><span className="saved-check">✓</span><div><strong>Готово! Твоя порція вже на спільному столі</strong><p>Щоб змінити порцію, відкрий це посилання в тому самому браузері</p><button onClick={() => { setTab('menu'); setSheet(true) }}>Змінити мою порцію <span>→</span></button></div><button className="notice-close" aria-label="Закрити повідомлення" onClick={() => setSavedNotice(false)}>×</button></div>}
        <div className="table-list">{menu.map((item, index) => <div className="table-row" key={item.id}><span className="table-row-index">0{index + 1}</span><span className="table-row-name">{item.name}</span><span className="table-row-qty">{menuTotal(state.totals, item.id)} <small>шт.</small></span></div>)}</div>
        <div className="grand-total"><span>УСЬОГО ВАРЕНИКІВ</span><strong>{confirmedCount}<small> шт.</small></strong></div>
        <button className="csv-button" onClick={() => downloadCsv(state.totals)}><span aria-hidden="true">↓</span>Завантажити список закупівлі (.csv)</button>
        {!lockedByServer && ownCount > 0 && <button className="edit-order" onClick={() => { setState((current) => ({ ...current, draft: { ...current.ownOrder } })); setTab('menu'); setSheet(true) }}>Змінити мою порцію <span>↗</span></button>}
      </section>}

      {tab === 'menu' && <footer className="sticky-action">
        {ownCount > 0 && !lockedByServer && <button className="cancel-link" onClick={() => setCancelPrompt(true)}>Скасувати мою порцію</button>}
        <button className="portion-button" onClick={() => !lockedByServer && setSheet(true)} disabled={lockedByServer || draftCount === 0 || loading}>
          <span className="portion-icon" aria-hidden="true">{draftCount === 0 ? '＋' : '🥟'}</span><span>{draftCount === 0 ? (loading ? 'Завантажуємо спільний стіл…' : lockedByServer ? 'Замовлення закрито' : 'Обери свою порцію') : <>Моя порція <span className="portion-detail">· {draftCount} шт. →</span></>}</span><span className="portion-arrow">{draftCount === 0 || lockedByServer ? '↑' : ''}</span>
        </button>
      </footer>}

      {sheet && !lockedByServer && <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setSheet(false) }}>
        <section className="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
          <div className="sheet-handle" /><div className="sheet-top"><div><span className="section-kicker">ТВОЯ ПОРЦІЯ</span><h2 id="sheet-title">Усе правильно?</h2></div><button className="close-sheet" aria-label="Закрити" onClick={() => setSheet(false)}>×</button></div>
          <div className="sheet-items">{menu.filter((item) => menuTotal(state.draft, item.id) > 0).map((item) => <div className="sheet-row" key={item.id}><span>{item.name}</span><strong>{menuTotal(state.draft, item.id)} <small>шт.</small></strong></div>)}</div>
          <div className="sheet-total"><span>РАЗОМ</span><strong>{draftCount} шт.</strong></div>
          {ownCount > 0 && <p className="sheet-note">Збереження оновить твою порцію на спільному столі.</p>}
          {errorMessage && !lockedByServer && <p className="sheet-error" role="alert">{errorMessage}</p>}
          <button className="confirm-button" disabled={draftCount === 0 || saving} onClick={saveOrder}>{saving ? 'Зберігаємо…' : ownCount > 0 ? 'Оновити мою порцію' : 'Додати до спільного столу'}<span>{saving ? '…' : '→'}</span></button>
        </section>
      </div>}

      {cancelPrompt && !lockedByServer && <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setCancelPrompt(false) }}><section className="cancel-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-title"><span className="cancel-mark">×</span><h2 id="cancel-title">Скасувати порцію?</h2><p>Твій вибір буде прибрано зі спільного столу.</p>{errorMessage && <p className="sheet-error" role="alert">{errorMessage}</p>}<button className="confirm-button" disabled={saving} onClick={cancelOrder}>{saving ? 'Скасовуємо…' : 'Так, скасувати порцію'}</button><button className="keep-order" onClick={() => setCancelPrompt(false)}>Залишити як є</button></section></div>}
      <div className="page-foot">ЗРОБЛЕНО З ТУРБОТОЮ · FUSE CAFÉ <span>✳</span></div>
    </main>
  )
}

export default App
