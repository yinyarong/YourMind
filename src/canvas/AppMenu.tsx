// The menu behind the three-line button: file commands, Help, theme and background.
import { MainMenu } from "@excalidraw/excalidraw";
import type { Session } from "./session";

export default function AppMenu({ session }: { session: Session }) {
  return (
    <MainMenu>
      <MainMenu.Item shortcut="⌘N" onSelect={() => void session.newMap()}>
        New map…
      </MainMenu.Item>
      <MainMenu.Item shortcut="⌘O" onSelect={() => void session.openDialog()}>
        Open…
      </MainMenu.Item>
      <MainMenu.Item shortcut="⇧⌘S" onSelect={() => void session.saveAs()}>
        Save as…
      </MainMenu.Item>
      <MainMenu.Item onSelect={session.showBackups}>Show backups of this map</MainMenu.Item>
      <MainMenu.DefaultItems.Help />
      <MainMenu.DefaultItems.ToggleTheme />
      <MainMenu.DefaultItems.ChangeCanvasBackground />
    </MainMenu>
  );
}
