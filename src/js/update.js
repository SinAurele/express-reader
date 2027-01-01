// Mise à jour de l'application Android. Le réseau et l'installation sont gérés en Java (Updater.java).
import { device } from './folders.js';

const MESSAGES = {
  current: () => 'L’application est à jour.',
  available: (version) => `La version ${version} est disponible.`,
  downloading: (version) => `Téléchargement de la version ${version}…`,
  permission: () => 'Autorisez l’installation pour Express Reader, revenez ici, puis touchez à nouveau « Installer la mise à jour ».',
  confirm: () => 'Confirmez l’installation dans la fenêtre d’Android.',
  cancelled: () => 'Android n’a pas installé la mise à jour. Un blocage (Bloqueur automatique, Play Protect) peut en être la cause.',
  refused: () => 'Android a refusé la mise à jour.',
  failed: () => 'Impossible de vérifier ou de télécharger. Vérifiez la connexion Internet.',
};

export function setUpUpdates($) {
  if (!device?.appVersion) return;
  $('update').hidden = false;
  const version = device.appVersion();
  if (!version) {
    $('update-version').textContent = 'Version d’essai : seule la version signée peut se mettre à jour.';
    $('btn-check-update').hidden = true;
    return;
  }
  $('update-version').textContent = `Version installée : ${version}`;
  const show = (message) => {
    $('update-status').hidden = false;
    $('update-status').textContent = message;
  };
  $('btn-check-update').onclick = () => {
    $('btn-check-update').disabled = true;
    $('btn-install-update').hidden = true;
    show('Vérification…');
    device.checkUpdate();
  };
  $('btn-install-update').onclick = () => {
    $('btn-install-update').disabled = true;
    device.installUpdate();
  };
  addEventListener('android-update', ({ detail }) => {
    const { state } = detail;
    const reason = detail.reason ? ` Raison donnée par Android : ${detail.reason}` : '';
    show(MESSAGES[state](detail.version) + reason);
    $('btn-check-update').disabled = state === 'downloading';
    $('btn-install-update').disabled = state === 'downloading';
    if (state === 'available') $('btn-install-update').hidden = false;
    if (state === 'current') $('btn-install-update').hidden = true;
    $(state === 'available' ? 'btn-install-update' : 'update-status').scrollIntoView({ block: 'nearest' });
  });
}
