import { useCallback, useEffect, useRef, useState } from 'react';
import { getSetting, requestPersistentStorage, setSetting } from './lib/db';
import { warmOcr } from './lib/ocr';
import { sharePending, startSharing } from './lib/sync';
import { S } from './strings';
import { Home } from './screens/Home';
import { StartTrip } from './screens/StartTrip';
import { Shopping } from './screens/Shopping';
import { Cashier } from './screens/Cashier';
import { purgeOldReceipts } from './lib/tripReceipts';
import { Settings } from './screens/Settings';
import { Feedback } from './screens/Feedback';
import { OcrCheck } from './screens/OcrCheck';
import { Results } from './screens/Results';
import { Search } from './screens/Search';
import { Explore, type Tab as ExploreTab } from './screens/Explore';
import { RecipeDetail } from './screens/Recipes';
import { ShoppingListScreen } from './screens/ShoppingList';
import { ComingSoon, type SoonFeature } from './screens/ComingSoon';
import { Profile } from './screens/Profile';
import { Pantry } from './screens/Pantry';
import { MyLife } from './screens/MyLife';
import { Games } from './screens/Games';
import { Family } from './screens/Family';
import { publish } from './lib/family';
import { QuestionFlow } from './components/QuestionFlow';
import { markShown, recordVisit, type QuestionSet } from './lib/visits';
import type { CategoryId } from './lib/categories';
import { Login } from './screens/Login';
import { NoticeBanner } from './components/NoticeBanner';
import { dismissNotice, loadNotices, type Notice } from './lib/notices';
import { LOGIN_REQUIRED, initAuth, onAccountChange, readReturn, savedAccount, type Account } from './lib/auth';

type Route = 'loading' | 'login' | 'explore' | 'home' | 'start' | 'shop' | 'cashier' | 'settings' | 'ocrcheck' | 'results' | 'search' | 'soon' | 'profile' | 'recipe' | 'list' | 'feedback' | 'pantry' | 'life' | 'games' | 'family';
/** Screens a back button can return to. */
type Base = 'explore' | 'home';

export default function App() {
  const [route, setRoute] = useState<Route>('loading');
  const routeRef = useRef(route);
  // A family owner's list and pantry are copied up whenever they move between screens.
  useEffect(() => {
    if (route !== 'loading' && route !== 'login') void publish();
  }, [route]);

  useEffect(() => {
    routeRef.current = route;
  }, [route]);
  const [tripId, setTripId] = useState<number | null>(null);
  const [testMode, setTestMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  // Where Search and New trip go back to, and which coming-soon tab is open.
  const [back, setBack] = useState<Base>('explore');
  const [searchCategory, setSearchCategory] = useState<CategoryId | null>(null);
  const [soon, setSoon] = useState<SoonFeature>('community');
  // Home's Scan item / Type it: which step the trip screen opens on. Used once.
  const [startCapture, setStartCapture] = useState<'tag' | 'typed' | null>(null);
  // Send feedback is reached from More, Profile and Settings; Back returns to whichever it was.
  const [settingsBack, setSettingsBack] = useState<'home' | 'profile'>('home');
  const [feedbackBack, setFeedbackBack] = useState<'explore' | 'settings' | 'profile'>('settings');
  const [notices, setNotices] = useState<Notice[]>([]);
  // The recipe open on the recipe screen, and which Explore tab to come back to.
  const [recipeSlug, setRecipeSlug] = useState<string | null>(null);
  const [exploreTab, setExploreTab] = useState<ExploreTab>('products');
  const [exploreVisit, setExploreVisit] = useState(0);
  // Where the shopping list's Back goes: Explore, the recipe it was opened from, or Search.
  const [listBack, setListBack] = useState<'explore' | 'recipe' | 'search'>('explore');
  // Profile questions due on this visit (2nd: about you, 3rd: household). Counted when the app comes to the front.
  const [due, setDue] = useState<{ id: string; set: QuestionSet | null } | null>(null);
  const accountId = account?.id;
  // Receipt photos older than 90 days are deleted each time the app opens.
  useEffect(() => {
    purgeOldReceipts().catch(() => {});
  }, []);
  const clearStartCapture = useCallback(() => setStartCapture(null), []);
  // Bumped when the visit popups close, so the Profile tab underneath shows the new answers.
  const [profileVersion, setProfileVersion] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    const check = () => {
      if (document.visibilityState === 'visible') recordVisit(accountId).then((set) => setDue({ id: accountId, set })).catch(() => undefined);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [accountId]);

  // Notices from Abaseria (incl. a breach notice): checked on open and whenever the app comes back to the front.
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') loadNotices().then(setNotices);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);

  useEffect(() => {
    requestPersistentStorage();
    // Start the OCR engine now so the first tag photo doesn't wait for it.
    warmOcr().catch((e) => console.warn('OCR warm-up failed', e));

    /** Where the app opens once the shopper is signed in: Explore. Reopening mid-trip goes straight back to the list. */
    async function enter() {
      const active = Number(await getSetting('activeTripId'));
      if (active) {
        setTripId(active);
        setRoute('shop');
      } else setRoute('explore');
    }

    const stop = onAccountChange((a) => {
      setAccount(a);
      if (!a) setRoute('login');
      else {
        if (routeRef.current === 'login') void enter();
        sharePending();
      }
    });

    (async () => {
      setTestMode((await getSetting('testMode')) === '1');
      if (!LOGIN_REQUIRED) {
        startSharing();
        return enter();
      }
      // The phone's record opens the app at once, even offline; Supabase checks it in the background.
      const saved = await savedAccount();
      const back = readReturn(window.location.href);
      if (saved && !back.finishing) {
        setAccount(saved);
        await enter();
      } else {
        setFinishing(back.finishing);
        setRoute('login');
      }
      const r = await initAuth();
      setFinishing(false);
      setAccount(r.account);
      if (r.redirecting) return setFinishing(true);
      if (!r.account) {
        setLoginError(r.error);
        return setRoute('login');
      }
      // Uploads finished trips that didn't make it last time (dev app only for now).
      startSharing();
      if (!saved || back.finishing) await enter();
    })();
    return stop;
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  /** Back into the trip in progress, or start one. */
  function scan(from: Base) {
    if (tripId) return setRoute('shop');
    setBack(from);
    setRoute('start');
  }
  /** Home's two buttons: into the trip (starting one first if needed), on the camera or on typing. */
  function addItem(how: 'tag' | 'typed') {
    setStartCapture(how);
    scan('explore');
  }
  function openExplore(tab: ExploreTab) {
    setStartCapture(null);
    setExploreTab(tab);
    setExploreVisit((n) => n + 1);
    setRoute('explore');
  }
  function openCart() {
    setRoute('home');
  }
  /** What the More menu opens, from any screen with the bottom bar. */
  const moreActions = {
    onRecipes: () => openExplore('recipes'),
    onBudget: () => openExplore('budget'),
    onPantry: () => setRoute('pantry'),
    onLife: () => setRoute('life'),
    onGames: () => setRoute('games'),
    onFamily: () => setRoute('family'),
    onProfile: () => setRoute('profile'),
    onCommunity: () => openSoon('community'),
    onFeedback: () => {
      setFeedbackBack('explore');
      setRoute('feedback');
    },
  };
  function search(from: Base, category?: CategoryId) {
    setBack(from);
    setSearchCategory(category ?? null);
    setRoute('search');
  }
  function openSoon(feature: SoonFeature) {
    setSoon(feature);
    setRoute('soon');
  }

  const notice = route === 'loading' ? null : notices[0];
  const banner = notice && (
    <NoticeBanner
      notice={notice}
      onClose={() => {
        void dismissNotice(notice.id);
        setNotices((list) => list.filter((n) => n.id !== notice.id));
      }}
    />
  );
  // Never over a trip, the cashier or sign-in: only where the shopper is browsing.
  const askNow = account && due?.id === account.id && (route === 'explore' || route === 'profile') ? due.set : null;
  const questions = askNow && account && (
    <QuestionFlow
      key={askNow}
      set={askNow}
      suggestedName={account.name}
      onShown={() => void markShown(account.id, askNow)}
      onClose={() => {
        setDue(null);
        setProfileVersion((v) => v + 1);
      }}
    />
  );
  return (
    <>
      {banner}
      {screen()}
      {questions}
    </>
  );

  function screen() {
    switch (route) {
      case 'loading':
        return <main className="screen" />;
      case 'login':
        return <Login key={loginError ?? ''} finishing={finishing} error={loginError} />;
      case 'explore':
        return (
          <Explore
            key={`${exploreTab}-${exploreVisit}`}
            initialTab={exploreTab}
            onRecipe={(slug) => {
              setRecipeSlug(slug);
              setExploreTab('recipes');
              setRoute('recipe');
            }}
            onList={() => {
              setExploreTab('products');
              setListBack('explore');
              setRoute('list');
            }}
            activeTripId={tripId}
            onScan={() => addItem('tag')}
            onType={() => addItem('typed')}
            onSearch={() => {
              setExploreTab('products');
              search('explore');
            }}
            onCart={openCart}
            onTrip={() => setRoute('shop')}
            more={{ onLife: moreActions.onLife, onGames: moreActions.onGames, onFamily: moreActions.onFamily, onPantry: moreActions.onPantry, onProfile: moreActions.onProfile, onCommunity: moreActions.onCommunity, onFeedback: moreActions.onFeedback }}
          />
        );
      case 'soon':
        return <ComingSoon key={soon} feature={soon} onExplore={() => openExplore('products')} onCart={openCart} onScan={() => scan('explore')} more={moreActions} />;
      case 'pantry':
        return <Pantry onExplore={() => openExplore('products')} onCart={openCart} more={moreActions} />;
      case 'life':
        return <MyLife onExplore={() => openExplore('products')} onCart={openCart} more={moreActions} />;
      case 'family':
        return <Family onExplore={() => openExplore('products')} onCart={openCart} more={moreActions} />;
      case 'games':
        return <Games onExplore={() => openExplore('products')} onCart={openCart} more={moreActions} />;
      case 'profile':
        return (
          <Profile
            key={profileVersion}
            account={account}
            onExplore={() => openExplore('products')}
            onCart={openCart}
            more={moreActions}
            onSettings={() => {
              setSettingsBack('profile');
              setRoute('settings');
            }}
            onFeedback={() => {
              setFeedbackBack('profile');
              setRoute('feedback');
            }}
          />
        );
      case 'home':
        return (
          <Home
            activeTripId={tripId}
            toast={toast}
            onStart={() => scan('home')}
            onContinue={() => setRoute('shop')}
            onSettings={() => {
              setSettingsBack('home');
              setRoute('settings');
            }}
            onSearch={() => search('home')}
            onExplore={() => openExplore('products')}
            more={moreActions}
          />
        );
      case 'start':
        return (
          <StartTrip
            testMode={testMode}
            onBack={() => {
              setStartCapture(null);
              setRoute(back);
            }}
            onStarted={async (id) => {
              await setSetting('activeTripId', String(id));
              setTripId(id);
              setRoute('shop');
            }}
          />
        );
      case 'shop':
        return (
          <Shopping
            tripId={tripId!}
            startCapture={startCapture}
            onStartUsed={clearStartCapture}
            onFinish={() => {
              setStartCapture(null);
              setRoute('cashier');
            }}
            onHome={() => {
              openExplore('products');
            }}
            onCancelled={() => {
              setStartCapture(null);
              setTripId(null);
              setToast(S.shop.cancelled);
              setRoute('home');
            }}
          />
        );
      case 'cashier':
        return (
          <Cashier
            tripId={tripId!}
            testMode={testMode}
            onBack={() => setRoute('shop')}
            onEnded={() => {
              sharePending();
              setTripId(null);
              setToast(S.cashier.thanks);
              setRoute('home');
            }}
          />
        );
      case 'settings':
        return (
          <Settings
            account={account}
            testMode={testMode}
            onTestMode={async (on) => {
              setTestMode(on);
              await setSetting('testMode', on ? '1' : '0');
            }}
            onOcrCheck={() => setRoute('ocrcheck')}
            onResults={() => setRoute('results')}
            onFeedback={() => {
              setFeedbackBack('settings');
              setRoute('feedback');
            }}
            onBack={() => setRoute(settingsBack)}
          />
        );
      case 'feedback':
        return <Feedback onBack={() => setRoute(feedbackBack)} />;
      case 'ocrcheck':
        return <OcrCheck onBack={() => setRoute('settings')} />;
      case 'results':
        return <Results onBack={() => setRoute('settings')} />;
      case 'recipe':
        return (
          <RecipeDetail
            key={recipeSlug ?? ''}
            slug={recipeSlug ?? ''}
            onBack={() => setRoute('explore')}
            onOpenList={() => {
              setListBack('recipe');
              setRoute('list');
            }}
          />
        );
      case 'list':
        return (
          <ShoppingListScreen
            onBack={() => {
              if (listBack === 'explore') setExploreTab('products');
              setRoute(listBack);
            }}
          />
        );
      case 'search':
        return (
          <Search
            key={searchCategory ?? 'all'}
            initialCategory={searchCategory}
            onBack={() => setRoute(back)}
            onOpenList={() => {
              setListBack('search');
              setRoute('list');
            }}
          />
        );
    }
  }
}
