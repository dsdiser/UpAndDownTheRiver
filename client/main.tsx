import React from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import ReactDOM from 'react-dom/client';
import './styles/global.css';
import appStyles from './components/App.module.css';
import { DiscordContextProvider, useDiscordSdk } from './hooks/useDiscordSdk';
import { Provider as JotaiProvider, useAtomValue } from 'jotai';
import useWebsocket from './hooks/useWebsocket';
import DebugOverlay from './components/debug-overlay/DebugOverlay';
import Background from './components/background/RiverSurface';
import { userAtom, roomMembersAtom } from './state/userAtoms';
import { reducedMotionAtom } from './state/motion';
import { gameStateAtom } from './state/gameStateAtom';
import { GameState } from './types/gameState';
import { AvatarOverlay } from './components/avatar-overlay/AvatarOverlay';
import LoadingScreen from './components/loading-screen/LoadingScreen';
import RoomInput from './components/room-input/RoomInput';
import SettingsMenu from './components/settings-menu/SettingsMenu';
import HowToPlay from './components/how-to-play/HowToPlay';
import MainMenu from './components/main-menu/MainMenu';
import { preloadCardImages } from './types/cards';
import { WebsocketContext } from './context/WebsocketContext';

const inIframe = window.self !== window.top;
let gameModule: Promise<typeof import('./components/game/Game')> | undefined;

function loadGame() {
  return gameModule ??= import('./components/game/Game').catch((error) => {
    gameModule = undefined;
    throw error;
  });
}

const Game = React.lazy(loadGame);

const App: React.FC = () => {
  const reduce = useAtomValue(reducedMotionAtom);
  React.useEffect(() => {
    document.documentElement.toggleAttribute('data-reduce-motion', reduce);
  }, [reduce]);
  const shouldAuth = inIframe; // Only authenticate if in an iframe (i.e. in Discord)
  preloadCardImages(); // Preload card images on app start for smoother experience later

  return (
    <MotionConfig reducedMotion={reduce ? 'always' : 'user'}>
      <Background />
      <DiscordContextProvider authenticateWithDiscord={shouldAuth}>
        <RiverApp />
      </DiscordContextProvider>
    </MotionConfig>
  );
};

const RiverApp: React.FC = () => {
  const { discordSdk, status, authenticated, accessToken, auth, error, instanceId } =
    useDiscordSdk();
  const user = useAtomValue(userAtom);
  const roomMembers = useAtomValue(roomMembersAtom);
  const gameState = useAtomValue(gameStateAtom);
  const inLobby = React.useDeferredValue(gameState === GameState.WaitingForPlayers);
  const [showHelp, setShowHelp] = React.useState(false);
  const openHelp = () => setShowHelp(true);
  const { send, connectionStatus, connectionError } = useWebsocket(instanceId);

  React.useEffect(() => {
    if (connectionStatus !== WebSocket.OPEN || gameState !== GameState.WaitingForPlayers) return;
    // Give the enabled lobby a frame to paint before starting the game download.
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        void loadGame().catch(() => { /* Retry if the game is opened after a failed preload. */ });
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [connectionStatus, gameState]);

  const debugOverlay = import.meta.env.DEV && !inIframe && (
    <DebugOverlay
      status={status}
      authenticated={authenticated}
      accessToken={accessToken}
      error={error}
      user={user}
      auth={auth}
      websocketStatus={connectionStatus}
      discordSdk={discordSdk}
    />
  );

  if (!user || connectionError) {
    return (
      <section className={appStyles.problem} role="alert">
        <h2>{user ? 'Unable to join' : 'Sign-in failed'}</h2>
        <p>{connectionError ?? (inIframe ? 'Discord could not sign you in.' : 'Could not start your guest session.')}</p>
        <button onClick={() => window.location.reload()}>Try again</button>
        {!inIframe && user && <a href="/">Open new room</a>}
      </section>
    );
  }

  if (connectionStatus !== WebSocket.OPEN) {
    return <>{debugOverlay}<LoadingScreen message="Connecting to room" /></>;
  }

  return (
    <WebsocketContext.Provider value={send}>
      <RoomInput initialRoomId={instanceId} />
      <SettingsMenu showAbout={!inIframe} onHelp={openHelp} />
      {showHelp && <HowToPlay onClose={() => setShowHelp(false)} />}
      {inLobby && (
        <AvatarOverlay
          users={roomMembers.map((m) => ({ id: m.id, avatar: m.avatar }))}
          accessToken={accessToken}
          discordSdk={discordSdk}
        />
      )}
      <div className={appStyles.app}>
        <React.Suspense fallback={<LoadingScreen message="Connecting to room" />}>
          <AnimatePresence initial={false}>
            {inLobby ? (
              <MainMenu key="lobby" onHelp={openHelp} isConnected={connectionStatus === WebSocket.OPEN} />
            ) : (
              <Game key="game" />
            )}
          </AnimatePresence>
        </React.Suspense>
      </div>
    </WebsocketContext.Provider>
  );
};

const root = ReactDOM.createRoot(document.getElementById('app')!);
root.render(
  <React.StrictMode>
    <JotaiProvider><App /></JotaiProvider>
  </React.StrictMode>
);
