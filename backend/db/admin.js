/** Donne (ou retire) le rôle administrateur à un compte existant.
 *
 *    npm run admin:grant -- prenom@exemple.tn            le compte devient administrateur
 *    npm run admin:grant -- prenom@exemple.tn --revoke   le compte redevient patient
 *
 *  Seul un compte patient peut être promu (un médecin garde son rôle pour ne pas perdre sa fiche).
 *  L'utilisateur doit se reconnecter pour que son nouveau rôle soit pris en compte. */
const pool = require('./index');

async function main() {
  const args = process.argv.slice(2);
  const email = args.find((a) => a.includes('@'))?.toLowerCase();
  const revoke = args.includes('--revoke');
  if (!email) throw new Error('Indiquez une adresse e-mail : npm run admin:grant -- prenom@exemple.tn');
  const { rows: [u] } = await pool.query('SELECT id, name, role FROM users WHERE email = $1', [email]);
  if (!u) throw new Error(`Aucun compte avec l’adresse ${email} : créez-le d’abord sur le site`);
  if (!revoke && u.role === 'doctor') throw new Error('Ce compte est un compte médecin : utilisez un compte patient ou un nouveau compte');
  await pool.query('UPDATE users SET role = $1 WHERE id = $2', [revoke ? 'patient' : 'admin', u.id]);
  console.log(`✓ ${u.name} (${email}) est maintenant ${revoke ? 'patient' : 'administrateur'} : reconnectez-vous sur le site.`);
}

main()
  .catch((err) => { console.error('Erreur :', err.message); process.exitCode = 1; })
  .finally(() => pool.end());
