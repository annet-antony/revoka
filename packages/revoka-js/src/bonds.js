// Revoka Bonds: a site-signed promise that an action can be undone.
// Spec: docs/spec-bonds.md  Schemas: bond / closure-certificate

export async function issueBond(_bond, _sitePrivateKey, _kid) { throw new Error('TODO: issueBond'); }
export async function verifyBond(_jws, _getSitePublicKey) { throw new Error('TODO: verifyBond'); }
/** Undo must only run after explicit user confirmation. */
export async function closeBond(_bondId, _outcome, _sitePrivateKey) { throw new Error('TODO: closeBond'); }
