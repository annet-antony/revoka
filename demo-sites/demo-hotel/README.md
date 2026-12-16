# Demo Hotel (demo)

Made-up hotel booking site. **Fictional brand**: not a real company.

What this site must do (TODO):
1. Accept a Revoka Lock in the `Revoka-Lock` header.
2. Run Revoka Check on the agent (`iss`) and verify the Lock.
3. Check Freeze before acting.
4. Show a confirmation screen to the user before booking.
5. Return a signed Revoka Bond with the booking.
6. Allow undo only after the user confirms.
