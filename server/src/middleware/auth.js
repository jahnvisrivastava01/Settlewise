import jwt from 'jsonwebtoken';
export function auth(req,res,next){
  const token=(req.headers.authorization||'').replace(/^Bearer\s+/,'');
  try { req.user=jwt.verify(token,process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({error:'Please sign in again.'}); }
}
