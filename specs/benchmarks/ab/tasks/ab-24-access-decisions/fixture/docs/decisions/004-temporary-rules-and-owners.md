# 004 Temporary rules and owners

Status: accepted

1. A rule may have `expiresAt` (epoch ms). From that instant on it does not exist.
2. The subject `owner` stands for the owner of the resource being checked. The owner of a path
   is its own `owner`, else the owner of the nearest path above that has one. An owner may be a
   user or a group; members of an owning group are owners.
3. An owner rule counts as a rule for the user (record 003 point 2).
4. The subject `everyone` matches every user and loses to any user or group rule at the same path.
