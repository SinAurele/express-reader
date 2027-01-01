// Mise à jour de l'application Android. La recherche est faite en Java (Updater.java), le téléchargement par le navigateur.
import { device } from './folders.js';

const MESSAGES = {
  current: () => 'L’application est à jour.',
  available: (version) => `La version ${version} est disponible.`,
  opened: () => 'Le téléchargement s’ouvre dans le navigateur. Ouvrez ensuite le fichier pour l’installer. '
    + 'Si le téléphone le refuse, désactivez le temps de l’installation le Bloqueur automatique.',
  refused: () => 'Aucun navigateur n’a pu ouvrir le téléchargement.',
  failed: () => 'Impossible de vérifier. Vérifiez la connexion Internet.',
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
  $('btn-install-update').onclick = () => device.downloadUpdate();
  addEventListener('android-update', ({ detail }) => {
    const { state } = detail;
    show(MESSAGES[state](detail.version));
    $('btn-check-update').disabled = false;
    if (state === 'available') $('btn-install-update').hidden = false;
    if (state === 'current') $('btn-install-update').hidden = true;
    $(state === 'available' ? 'btn-install-update' : 'update-status').scrollIntoView({ block: 'nearest' });
  });
}
