// Cedar policy: what a confirmed intent allows.
// TODO (week 2): load with @cedar-policy/cedar-wasm and call isAuthorized()
// from the demo sites before acting.

// Agents may book only when the price is within the user's signed limit.
permit (
  principal is Revoka::Agent,
  action == Revoka::Action::"book",
  resource is Revoka::Offer
)
when {
  context.intent.confirmed &&
  resource.price <= context.intent.limits.maxPrice &&
  resource.quantity <= context.intent.limits.maxQuantity
};

// Nothing is allowed while Freeze is on.
forbid (principal, action, resource)
when { context.frozen };
