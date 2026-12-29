# 002 Actions include each other

Status: accepted

1. Allowing `write` also allows `read`. Allowing `delete` also allows `write` and `read`.
2. Denying `read` also denies `write` and `delete`. Denying `write` also denies `delete`.
3. A deny never travels the other way: denying `delete` leaves `write` and `read` alone.
