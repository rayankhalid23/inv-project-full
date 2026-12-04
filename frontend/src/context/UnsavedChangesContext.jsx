import React, {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Router,
  UNSAFE_NavigationContext,
  UNSAFE_createBrowserHistory,
  useLocation,
} from 'react-router-dom';
import UnsavedChangesModal from '../components/common/UnsavedChangesModal';

const UnsavedChangesContext = createContext(null);

function normalizeTargetPath(to, currentLocation) {
  if (!to) {
    return {
      pathname: currentLocation?.pathname || '/',
      search: currentLocation?.search || '',
    };
  }
  if (typeof to === 'string') {
    const hashIdx = to.indexOf('#');
    const withoutHash = hashIdx >= 0 ? to.slice(0, hashIdx) : to;
    const queryIdx = withoutHash.indexOf('?');
    const rawPathname = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
    const rawSearch = queryIdx >= 0 ? withoutHash.slice(queryIdx) : '';
    return {
      pathname: rawPathname || currentLocation?.pathname || '/',
      search: rawSearch,
    };
  }
  return {
    pathname: to.pathname || currentLocation?.pathname || '/',
    search: to.search !== undefined ? to.search : '',
  };
}

function isSameDestination(currentLocation, to) {
  const next = normalizeTargetPath(to, currentLocation);
  const curPath = currentLocation?.pathname || '/';
  const curSearch = currentLocation?.search || '';
  return next.pathname === curPath && next.search === curSearch;
}

/**
 * مستودع مشترك لحارس التعديلات غير المحفوظة (يسمح للراوتر والقائمة الجانبية
 * والصفحات بالتنسيق دون التسبب في إعادة تصيير غير ضرورية للتطبيق).
 */
export function createUnsavedGuardStore() {
  const listeners = new Set();
  const guardState = {
    activeGuard: null, // { isDirty: () => boolean, requestLeave: (proceedFn) => void }
    allowNextPop: false,
    allowNextPopTimer: null,
  };

  return {
    setGuard(guard) {
      guardState.activeGuard = guard;
      listeners.forEach((fn) => fn());
    },
    clearGuard(guard) {
      if (!guard || guardState.activeGuard === guard) {
        guardState.activeGuard = null;
        listeners.forEach((fn) => fn());
      }
    },
    isDirty() {
      return Boolean(guardState.activeGuard?.isDirty?.());
    },
    requestLeave(proceedFn) {
      if (guardState.activeGuard?.isDirty?.()) {
        guardState.activeGuard.requestLeave(proceedFn);
        return false;
      }
      proceedFn?.();
      return true;
    },
    allowNextPopOnce() {
      guardState.allowNextPop = true;
      if (guardState.allowNextPopTimer) {
        clearTimeout(guardState.allowNextPopTimer);
      }
      guardState.allowNextPopTimer = setTimeout(() => {
        guardState.allowNextPop = false;
        guardState.allowNextPopTimer = null;
      }, 600);
    },
    consumeAllowNextPop() {
      if (!guardState.allowNextPop) return false;
      guardState.allowNextPop = false;
      if (guardState.allowNextPopTimer) {
        clearTimeout(guardState.allowNextPopTimer);
        guardState.allowNextPopTimer = null;
      }
      return true;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export const UnsavedChangesProvider = ({ store: externalStore = null, children }) => {
  const storeRef = useRef(externalStore);
  if (!storeRef.current) {
    storeRef.current = createUnsavedGuardStore();
  }

  const value = useMemo(() => {
    const store = storeRef.current;
    return {
      store,
      confirmNavigation: (proceedFn) => store.requestLeave(proceedFn),
      hasUnsavedChanges: () => store.isDirty(),
    };
  }, []);

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
    </UnsavedChangesContext.Provider>
  );
};

export function useUnsavedChanges() {
  const ctx = useContext(UnsavedChangesContext);
  if (!ctx) {
    return {
      store: null,
      confirmNavigation: (proceedFn) => {
        proceedFn?.();
        return true;
      },
      hasUnsavedChanges: () => false,
    };
  }
  return ctx;
}

/**
 * بديل BrowserRouter مع دعم اعتراض زر الرجوع في المتصفح والهاتف (popstate)
 * عند وجود تعديلات غير محفوظة، دون تفريغ حالة الصفحة.
 */
export const GuardedBrowserRouter = ({
  basename,
  children,
  useTransitions,
  window: targetWindow,
}) => {
  const storeRef = useRef(null);
  if (!storeRef.current) {
    storeRef.current = createUnsavedGuardStore();
  }

  const historyRef = useRef(null);
  if (!historyRef.current) {
    historyRef.current = UNSAFE_createBrowserHistory({
      window: targetWindow,
      v5Compat: true,
    });
  }
  const history = historyRef.current;
  const win = targetWindow || (typeof window !== 'undefined' ? window : null);

  const [state, setStateImpl] = useState({
    action: history.action,
    location: history.location,
  });

  const lastIdxRef = useRef(
    typeof win?.history?.state?.idx === 'number' ? win.history.state.idx : 0
  );
  const rewindingRef = useRef(false);

  const setState = useCallback(
    (newState) => {
      if (useTransitions === false) {
        setStateImpl(newState);
      } else {
        startTransition(() => setStateImpl(newState));
      }
    },
    [useTransitions]
  );

  useLayoutEffect(() => {
    const store = storeRef.current;
    return history.listen((update) => {
      const nextIdx =
        typeof win?.history?.state?.idx === 'number'
          ? win.history.state.idx
          : null;

      if (rewindingRef.current) {
        rewindingRef.current = false;
        if (nextIdx !== null) lastIdxRef.current = nextIdx;
        return;
      }

      if (update.action === 'POP' && store.isDirty()) {
        if (!store.consumeAllowNextPop()) {
          const prevIdx = lastIdxRef.current;
          const deltaBackToCurrent =
            nextIdx !== null && typeof prevIdx === 'number' && prevIdx !== nextIdx
              ? prevIdx - nextIdx
              : 1;

          rewindingRef.current = true;
          history.go(deltaBackToCurrent);

          store.requestLeave(() => {
            store.allowNextPopOnce();
            history.go(-deltaBackToCurrent);
          });
          return;
        }
      }

      if (update.action !== 'POP') {
        store.consumeAllowNextPop();
      }

      if (nextIdx !== null) {
        lastIdxRef.current = nextIdx;
      }
      setState(update);
    });
  }, [history, setState, win]);

  return (
    <Router
      basename={basename}
      location={state.location}
      navigationType={state.action}
      navigator={history}
      useTransitions={useTransitions}
    >
      <UnsavedChangesProvider store={storeRef.current}>
        {children}
      </UnsavedChangesProvider>
    </Router>
  );
};

/**
 * خطّاف حماية الواجهات ذات التعديلات غير المحفوظة:
 * - يعترض روابط React Router (<Link>, navigate, setSearchParams) في BrowserRouter و MemoryRouter
 * - ينسّق مع GuardedBrowserRouter لاعتراض زر الرجوع في المتصفح/الهاتف
 * - يحمي من إغلاق أو تحديث التبويب (beforeunload)
 * - يعيد دالة requestNavigation(fn) لحماية التنقلات الداخلية (مثل تبديل التبويبات أو الرجوع لفهرس الهاتف)
 * - يعيد خصائص نافذة التأكيد الجاهزة للعرض عبر <UnsavedChangesModal {...modalProps} />
 */
export function useUnsavedChangesGuard({
  when,
  onSave,
  onDiscard,
  title,
  description,
  saveLabel,
  discardLabel,
  stayLabel,
}) {
  const { store } = useUnsavedChanges();
  const navCtx = useContext(UNSAFE_NavigationContext);
  const location = useLocation();

  const [promptOpen, setPromptOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const whenRef = useRef(Boolean(when));
  whenRef.current = Boolean(when);

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const onDiscardRef = useRef(onDiscard);
  onDiscardRef.current = onDiscard;

  const locationRef = useRef(location);
  locationRef.current = location;

  const pendingActionRef = useRef(null);
  const bypassRef = useRef(false);

  const runBypassed = useCallback((fn) => {
    if (!fn) return;
    bypassRef.current = true;
    try {
      fn();
    } finally {
      bypassRef.current = false;
    }
  }, []);

  const requestNavigation = useCallback(
    (proceedFn) => {
      if (!whenRef.current || bypassRef.current) {
        runBypassed(proceedFn);
        return true;
      }
      pendingActionRef.current = proceedFn;
      setPromptOpen(true);
      return false;
    },
    [runBypassed]
  );

  // تسجيل الحارس في المستودع المشترك (للـ popstate وزر تسجيل الخروج)
  useEffect(() => {
    if (!store) return undefined;
    const guard = {
      isDirty: () => whenRef.current && !bypassRef.current,
      requestLeave: (proceedFn) => {
        pendingActionRef.current = proceedFn;
        setPromptOpen(true);
      },
    };
    store.setGuard(guard);
    return () => {
      store.clearGuard(guard);
    };
  }, [store]);

  // اعتراض push / replace / go على navigator الخاص بـ React Router (يعمل مع BrowserRouter و MemoryRouter)
  useEffect(() => {
    const navigator = navCtx?.navigator;
    if (!navigator || !when) return undefined;

    const origPush = navigator.push?.bind(navigator);
    const origReplace = navigator.replace?.bind(navigator);
    const origGo = navigator.go?.bind(navigator);

    if (origPush) {
      navigator.push = (to, state, opts) => {
        if (bypassRef.current || !whenRef.current || isSameDestination(locationRef.current, to)) {
          return origPush(to, state, opts);
        }
        pendingActionRef.current = () => origPush(to, state, opts);
        setPromptOpen(true);
      };
    }

    if (origReplace) {
      navigator.replace = (to, state, opts) => {
        if (bypassRef.current || !whenRef.current || isSameDestination(locationRef.current, to)) {
          return origReplace(to, state, opts);
        }
        pendingActionRef.current = () => origReplace(to, state, opts);
        setPromptOpen(true);
      };
    }

    if (origGo) {
      navigator.go = (delta) => {
        if (bypassRef.current || !whenRef.current || delta === 0) {
          return origGo(delta);
        }
        pendingActionRef.current = () => {
          store?.allowNextPopOnce?.();
          origGo(delta);
        };
        setPromptOpen(true);
      };
    }

    return () => {
      if (origPush) navigator.push = origPush;
      if (origReplace) navigator.replace = origReplace;
      if (origGo) navigator.go = origGo;
    };
  }, [navCtx, when, store]);

  // حماية إغلاق أو إعادة تحميل تبويب المتصفح
  useEffect(() => {
    if (!when) return undefined;
    const handleBeforeUnload = (e) => {
      if (!whenRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [when]);

  const handleCancel = useCallback(() => {
    if (saving) return;
    pendingActionRef.current = null;
    setPromptOpen(false);
  }, [saving]);

  const handleDiscard = useCallback(() => {
    if (saving) return;
    const nextAction = pendingActionRef.current;
    pendingActionRef.current = null;
    onDiscardRef.current?.();
    setPromptOpen(false);
    store?.allowNextPopOnce?.();
    runBypassed(nextAction);
  }, [saving, runBypassed, store]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ok = onSaveRef.current ? await onSaveRef.current() : true;
      if (ok !== false) {
        const nextAction = pendingActionRef.current;
        pendingActionRef.current = null;
        setPromptOpen(false);
        store?.allowNextPopOnce?.();
        runBypassed(nextAction);
      } else {
        // فشل التحقق أو الحفظ: نُغلق النافذة ليتمكن المستخدم من تصحيح الحقول دون المغادرة
        pendingActionRef.current = null;
        setPromptOpen(false);
      }
    } finally {
      setSaving(false);
    }
  }, [saving, runBypassed, store]);

  const modalProps = useMemo(
    () => ({
      open: promptOpen,
      saving,
      title,
      description,
      saveLabel,
      discardLabel,
      stayLabel,
      onSave: handleSave,
      onDiscard: handleDiscard,
      onCancel: handleCancel,
    }),
    [
      promptOpen,
      saving,
      title,
      description,
      saveLabel,
      discardLabel,
      stayLabel,
      handleSave,
      handleDiscard,
      handleCancel,
    ]
  );

  return {
    requestNavigation,
    modalProps,
    UnsavedChangesModal,
  };
}
