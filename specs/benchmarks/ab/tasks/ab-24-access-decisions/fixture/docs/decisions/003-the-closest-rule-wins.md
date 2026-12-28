# 003 The closest rule wins

Status: accepted. Replaces point 4 of record 001 (only its second sentence).

1. Of the rules that apply to a check, only those on the deepest path count.
2. Among those, a rule whose subject is the user beats a rule for one of the user's groups.
3. Between groups at the same path, the group fewer membership steps from the user wins. The
   steps are the shortest chain.
4. What is still tied is decided for deny.
5. With no rule that applies, the answer is no.
