import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { getFirstUser, updateUserPassword } from './db';

// For operators locked out without email: `docker exec <container> node dist/reset-password.js`
const user = getFirstUser();
if (!user) {
  console.error('Todavía no hay ninguna cuenta: abre Mira y créala.');
  process.exit(1);
}
const password = crypto.randomBytes(12).toString('base64url');
updateUserPassword(user.id, bcrypt.hashSync(password, 12));
console.log(`Contraseña nueva de ${user.email}: ${password}\nSe cerraron todas las sesiones. Cámbiala en Configuración → Cuenta.`);
