import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/global.css';
import appStyles from './components/App.module.css';
import { DiscordContextProvider, useDiscordSdk } from './hooks/useDiscordSdk';
import { Provider as JotaiProvider, useAtomValue } from 'jotai';
import useWebsocket from './hooks/useWebsocket';
import DebugOverlay from './components/debug-overlay/DebugOverlay';
import Background from './components/background/RiverSurface';
import { userAtom, roomMembersAtom } from './state/userAtoms';
import { gameStateAtom } from './state/gameStateAtom';
import { GameState } from './types/gameState';
import { AvatarOverlay } from './components/avatar-overlay/AvatarOverlay';
import LoadingScreen from './components/loading-screen/LoadingScreen';
import RoomInput from './components/room-input/RoomInput';
import SettingsMenu from './components/settings-menu/SettingsMenu';
import MainMenu from './components/main-menu/MainMenu';
import Game from './components/game/Game';
import { preloadCardImages } from './types/cards';
import { WebsocketContext } from './context/WebsocketContext';

const inIframe = window.self !== window.top;

const App: React.FC = () => {
  const shouldAuth = inIframe; // Only authenticate if in an iframe (i.e. in Discord)
  preloadCardImages(); // Preload card images on app start for smoother experience later

  return (
    <>
      <Background />
      <JotaiProvider>
        <DiscordContextProvider authenticateWithDiscord={shouldAuth}>
          <RiverApp />
        </DiscordContextProvider>
      </JotaiProvider>
    </>
  );
};

const RiverApp: React.FC = () => {
  const { discordSdk, status, authenticated, accessToken, auth, error, instanceId } =
    useDiscordSdk();
  const user = useAtomValue(userAtom);
  const roomMembers = useAtomValue(roomMembersAtom);
  const gameState = useAtomValue(gameStateAtom);
  const { send, connectionStatus, connectionError } = useWebsocket(instanceId);

  const debugOverlay = !inIframe && (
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

  if (!user) {
    return (
      <>
        {debugOverlay}
        <div>
          <div>Failed to authenticate with Discord, try relaunching the activity!</div>
          <div> Debug info: {error ? error.message : 'Unknown error'}</div>
        </div>
      </>
    );
  }

  if ([0, 3].includes(connectionStatus)) {
    return (
      <>
        {debugOverlay}
        <LoadingScreen message={connectionError ?? 'Connecting to room'} />
      </>
    );
  }

  return (
    <WebsocketContext.Provider value={send}>
      <RoomInput initialRoomId={instanceId} />
      <SettingsMenu showAbout={!inIframe} />
      {gameState === GameState.WaitingForPlayers && (
        <AvatarOverlay
          users={roomMembers.map((m) => ({ id: m.id, avatar: m.avatar }))}
          accessToken={accessToken}
          discordSdk={discordSdk}
        />
      )}
      <div className={appStyles.app}>
        {gameState === GameState.WaitingForPlayers ? (
          <MainMenu isConnected={connectionStatus === WebSocket.OPEN} />
        ) : (
          <Game />
        )}
      </div>
    </WebsocketContext.Provider>
  );
};

const root = ReactDOM.createRoot(document.getElementById('app')!);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
