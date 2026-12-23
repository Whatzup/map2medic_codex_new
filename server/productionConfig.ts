export function validateProductionConfig(env=process.env){
  if(env.NODE_ENV!=='production'&&env.MAP2MEDIC_PROD!=='1')return;
  if((env.PAYMENT_GATEWAY==='mock'||env.PAYMENT_MODE==='mock')&&env.ALLOW_REMOTE_MOCK_PAYMENTS!=='1')
    throw Error('Mock payments are forbidden in production');
  const {JWT_SECRET,ADMIN_JWT_SECRET,APP_URL}=env;
  if(!JWT_SECRET||!ADMIN_JWT_SECRET||JWT_SECRET.trim().length<32||ADMIN_JWT_SECRET.trim().length<32||JWT_SECRET===ADMIN_JWT_SECRET)
    throw Error('Configure distinct production authentication secrets of at least 32 characters');
  if(!APP_URL||new URL(APP_URL).protocol!=='https:')throw Error('Configure an HTTPS APP_URL');
}
