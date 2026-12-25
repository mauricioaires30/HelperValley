import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';

interface Status {
  enabled: boolean;
  quitOnClose: boolean;
  state: 'ok' | 'paused' | 'source-missing' | 'error';
  message: string | null;
  lastCopyAt: number | null;
  saves: number;
  sources: string[];
  mirror: string;
  mirrorCustom: boolean;
  version: string;
}

const pt = !navigator.language.toLowerCase().startsWith('en');
const T = pt
  ? {
      version: (v: string) => `Versão ${v}`,
      ok: (n: number) => (n === 1 ? 'Copiando 1 save' : `Copiando ${n} saves`),
      off: 'Cópia desligada',
      missing: 'Pasta de saves do jogo não encontrada',
      missingDetail: 'Abra o Stardew Valley e salve pelo menos uma vez. Procurando em:',
      error: 'Algo deu errado ao copiar',
      detail: 'Seus saves originais nunca são alterados.',
      last: (when: string) => `Última cópia: ${when}`,
      never: 'Nenhuma cópia nova desde que o app abriu.',
      enabled: 'Copiar saves automaticamente',
      quitOnClose: 'Encerrar o app ao fechar a janela',
      folder: 'Pasta da cópia (é esta que você abre no site)',
      open: 'Abrir pasta',
      choose: 'Trocar pasta',
      chooseTitle: 'Onde guardar a cópia dos saves?',
      reset: 'Voltar para Documentos',
      moved: 'Pasta trocada. No site, clique em "Trocar pasta" e escolha esta. A cópia antiga continua onde estava.',
      gameFolder: 'Essa é a pasta do próprio jogo. Escolha outra, para a cópia não se misturar com os saves originais.',
      browserBlocked: 'Os navegadores não deixam o site abrir pastas nesse lugar. Escolha outro, como Documentos.',
      notWritable: 'O app não consegue gravar nesse lugar. Escolha outro.',
      trayKeep: 'Fechar a janela deixa o app rodando no canto da barra de tarefas (ícone da galinha). Para encerrar: botão direito no ícone → "Sair".',
      trayQuit: 'Fechar a janela encerra o app, e o site deixa de atualizar ao vivo.',
      pausedDeletes: 'A pasta do jogo está vazia: nada foi apagado da cópia.',
      deletesBlocked: 'A pasta da cópia tem arquivos que não são do app: ela recebe cópias, mas nada é apagado dela.',
      duplicates: (names: string) => `Save com o mesmo nome em duas pastas do jogo: ${names}. Usando o primeiro.`,
      updateText: (v: string) => `Nova versão disponível: ${v}`,
      updateButton: 'Atualizar agora',
      updating: 'Baixando a atualização…',
      updateFailed: 'Não deu para atualizar. Tente de novo mais tarde.',
    }
  : {
      version: (v: string) => `Version ${v}`,
      ok: (n: number) => (n === 1 ? 'Copying 1 save' : `Copying ${n} saves`),
      off: 'Copying is off',
      missing: "The game's save folder wasn't found",
      missingDetail: 'Open Stardew Valley and save at least once. Looking in:',
      error: 'Something went wrong while copying',
      detail: 'Your original saves are never changed.',
      last: (when: string) => `Last copy: ${when}`,
      never: 'No new copy since the app opened.',
      enabled: 'Copy saves automatically',
      quitOnClose: 'Quit the app when the window closes',
      folder: 'Copy folder (the one you open on the site)',
      open: 'Open folder',
      choose: 'Change folder',
      chooseTitle: 'Where should the copy of your saves go?',
      reset: 'Back to Documents',
      moved: 'Folder changed. On the site, click "Change folder" and pick this one. The old copy stays where it was.',
      gameFolder: "That's the game's own folder. Pick another one, so the copy doesn't mix with the original saves.",
      browserBlocked: "Browsers don't let the site open folders there. Pick another place, like Documents.",
      notWritable: "The app can't write there. Pick another place.",
      trayKeep: 'Closing the window keeps the app running in the corner of the taskbar (chicken icon). To quit: right-click the icon → "Quit".',
      trayQuit: 'Closing the window quits the app, and the site stops updating live.',
      pausedDeletes: "The game's folder is empty: nothing was deleted from the copy.",
      deletesBlocked: "The copy folder has files that aren't the app's: it gets copies, but nothing is deleted from it.",
      duplicates: (names: string) => `A save with the same name in two game folders: ${names}. Using the first one.`,
      updateText: (v: string) => `New version available: ${v}`,
      updateButton: 'Update now',
      updating: 'Downloading the update…',
      updateFailed: "Couldn't update. Try again later.",
    };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function render(s: Status) {
  $('version').textContent = T.version(s.version);
  const off = !s.enabled;
  $('state').textContent = off ? T.off : s.state === 'source-missing' ? T.missing : s.state === 'error' ? T.error : T.ok(s.saves);
  $('dot').className = `dot ${off ? 'dot--off' : s.state === 'ok' ? 'dot--on' : 'dot--warn'}`;
  const notes: string[] = [];
  if (s.state === 'source-missing') notes.push(`${T.missingDetail} ${s.sources.join(' · ')}`);
  else notes.push(T.detail);
  if (s.message === 'paused-deletes') notes.push(T.pausedDeletes);
  else if (s.message === 'deletes-blocked') notes.push(T.deletesBlocked);
  else if (s.message?.startsWith('duplicates:')) notes.push(T.duplicates(s.message.slice('duplicates:'.length)));
  else if (s.state === 'error' && s.message) notes.push(s.message);
  $('detail').textContent = notes.join(' ');
  $('last').textContent = s.lastCopyAt ? T.last(new Date(s.lastCopyAt).toLocaleString()) : T.never;
  $('folder').textContent = s.mirror;
  $('reset').hidden = !s.mirrorCustom;
  $<HTMLInputElement>('enabled').checked = s.enabled;
  $<HTMLInputElement>('quit-on-close').checked = s.quitOnClose;
  $('tray').textContent = s.quitOnClose ? T.trayQuit : T.trayKeep;
}

async function refresh() {
  render(await invoke<Status>('get_status'));
}

function folderNote(text: string) {
  $('folder-note').textContent = text;
  $('folder-note').hidden = !text;
}

/** The app's error codes for a place that can't hold the copy. */
const BAD_PLACE: Record<string, string> = { 'game-folder': T.gameFolder, 'browser-blocked': T.browserBlocked };

async function chooseFolder() {
  const button = $<HTMLButtonElement>('choose');
  button.disabled = true;
  folderNote('');
  try {
    if (await invoke<boolean>('choose_mirror', { title: T.chooseTitle })) folderNote(T.moved);
  } catch (code) {
    folderNote(BAD_PLACE[String(code)] ?? T.notWritable);
  } finally {
    button.disabled = false;
  }
}

async function checkUpdate() {
  let update: Update | null = null;
  try {
    update = await check();
  } catch {
    return; // Offline, or no release yet.
  }
  if (!update) return;
  const found = update;
  $('update').hidden = false;
  $('update-text').textContent = T.updateText(found.version);
  const button = $<HTMLButtonElement>('update-button');
  button.textContent = T.updateButton;
  button.onclick = async () => {
    button.disabled = true;
    $('update-text').textContent = T.updating;
    try {
      await found.downloadAndInstall();
      await relaunch();
    } catch {
      $('update-text').textContent = T.updateFailed;
      button.disabled = false;
    }
  };
}

$<HTMLInputElement>('enabled').onchange = (e) => void invoke('set_enabled', { enabled: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>('quit-on-close').onchange = (e) => void invoke('set_quit_on_close', { quit: (e.target as HTMLInputElement).checked });
$('enabled-label').textContent = T.enabled;
$('quit-on-close-label').textContent = T.quitOnClose;
$('open').textContent = T.open;
$('open').onclick = () => void invoke('open_mirror').catch(() => folderNote(T.notWritable));
$('folder-label').textContent = T.folder;
$('choose').textContent = T.choose;
$('choose').onclick = () => void chooseFolder();
$('reset').textContent = T.reset;
$('reset').onclick = () => void invoke('reset_mirror').then(() => folderNote(T.moved));

void listen<Status>('status', (event) => render(event.payload));
void refresh();
void checkUpdate();
