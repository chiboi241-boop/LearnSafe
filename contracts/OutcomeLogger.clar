;; OutcomeLogger.clar
;; Core smart contract for logging learning outcomes in special needs education.
;; Provides immutable recording of student milestones, assessments, and progress.
;; Ensures only authorized parties can log and view data.
;; Integrates with privacy-focused anonymization in the broader system.

;; Constants for error codes
(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-INVALID-STUDENT u101)
(define-constant ERR-INVALID-DESCRIPTION u102)
(define-constant ERR-INVALID-METADATA u103)
(define-constant ERR-INVALID-TYPE u104)
(define-constant ERR-OUTCOME-NOT-FOUND u105)
(define-constant ERR-ALREADY-LOGGED u106)
(define-constant ERR_UPDATE_WINDOW_EXPIRED u107)
(define-constant ERR_MAX_OUTCOMES_REACHED u108)
(define-constant ERR_INVALID_TAG u109)
(define-constant ERR_NO_PERMISSION_TO_UPDATE u110)
(define-constant ERR_INVALID_AMOUNT u111)
(define-constant ERR_PAUSED u112)
(define-constant ERR_INVALID_VERSION u113)

;; Constants for configuration
(define-constant MAX_DESCRIPTION_LEN u256)
(define-constant MAX_METADATA_LEN u512)
(define-constant MAX_TAGS u10)
(define-constant MAX_TAG_LEN u50)
(define-constant UPDATE_WINDOW_BLOCKS u144) ;; ~1 day in Stacks (10-min blocks)
(define-constant MAX_OUTCOMES_PER_STUDENT u1000)

;; Data variables
(define-data-var contract-paused bool false)
(define-data-var admin principal tx-sender)
(define-data-var global-outcome-counter uint u0)

;; Data maps
(define-map students
  { student-id: principal }
  { 
    owner: principal, ;; Typically parent or guardian
    registered-at: uint,
    active: bool,
    outcome-count: uint
  }
)

(define-map authorized-loggers
  { student-id: principal, logger: principal }
  { 
    role: (string-utf8 50), ;; e.g., "educator", "parent"
    added-at: uint,
    can-update: bool,
    can-delete: bool
  }
)

(define-map outcomes
  { outcome-id: uint }
  { 
    student-id: principal,
    logger: principal,
    description: (string-utf8 MAX_DESCRIPTION_LEN),
    metadata: (string-utf8 MAX_METADATA_LEN),
    outcome-type: uint, ;; 0: milestone, 1: assessment, 2: progress note, etc.
    timestamp: uint,
    block-height: uint,
    tags: (list MAX_TAGS (string-utf8 MAX_TAG_LEN)),
    version: uint,
    active: bool
  }
)

(define-map outcome-versions
  { outcome-id: uint, version: uint }
  { 
    description: (string-utf8 MAX_DESCRIPTION_LEN),
    metadata: (string-utf8 MAX_METADATA_LEN),
    updated-by: principal,
    update-timestamp: uint
  }
)

(define-map student-outcome-ids
  { student-id: principal }
  (list MAX_OUTCOMES_PER_STUDENT uint)
)

;; Read-only helper functions - Must be defined first
(define-read-only (get-student (student-id principal))
  (map-get? students {student-id: student-id})
)

(define-read-only (get-logger-auth (student-id principal) (logger principal))
  (map-get? authorized-loggers {student-id: student-id, logger: logger})
)

(define-read-only (get-outcome (outcome-id uint))
  (map-get? outcomes {outcome-id: outcome-id})
)

;; Private validation functions
(define-private (is-admin (caller principal))
  (is-eq caller (var-get admin))
)

(define-private (is-student-owner (student-id principal) (caller principal))
  (match (get-student student-id)
    entry (is-eq (get owner entry) caller)
    false
  )
)

(define-private (has-logger-auth (student-id principal) (logger principal))
  (is-some (get-logger-auth student-id logger))
)

(define-private (check-can-update (student-id principal) (logger principal))
  (match (get-logger-auth student-id logger)
    auth (get can-update auth)
    false
  )
)

(define-private (validate-description (desc (string-utf8 MAX_DESCRIPTION_LEN)))
  (and (> (len desc) u0) (<= (len desc) MAX_DESCRIPTION_LEN))
)

(define-private (validate-metadata (meta (string-utf8 MAX_METADATA_LEN)))
  (<= (len meta) MAX_METADATA_LEN)
)

(define-private (check-tag (tag (string-utf8 MAX_TAG_LEN)) (acc bool))
  (and acc (> (len tag) u0) (<= (len tag) MAX_TAG_LEN))
)

(define-private (validate-tags (tags (list MAX_TAGS (string-utf8 MAX_TAG_LEN))))
  (fold check-tag tags true)
)

;; Public read-only functions
(define-read-only (get-student-info (student-id principal))
  (get-student student-id)
)

(define-read-only (get-authorized-logger-info (student-id principal) (logger principal))
  (get-logger-auth student-id logger)
)

(define-read-only (get-outcome-version (outcome-id uint) (version uint))
  (map-get? outcome-versions {outcome-id: outcome-id, version: version})
)

(define-read-only (list-outcomes-for-student (student-id principal))
  (default-to (list) (map-get? student-outcome-ids {student-id: student-id}))
)

(define-read-only (is-contract-paused)
  (var-get contract-paused)
)

;; Public functions

(define-public (set-admin (new-admin principal))
  (if (is-admin tx-sender)
    (begin
      (var-set admin new-admin)
      (ok true)
    )
    (err ERR-UNAUTHORIZED)
  )
)

(define-public (pause-contract)
  (if (is-admin tx-sender)
    (begin
      (var-set contract-paused true)
      (ok true)
    )
    (err ERR_UNAUTHORIZED)
  )
)

(define-public (unpause-contract)
  (if (is-admin tx-sender)
    (begin
      (var-set contract-paused false)
      (ok true)
    )
    (err ERR_UNAUTHORIZED)
  )
)

(define-public (register-student (student-id principal))
  (if (var-get contract-paused)
    (err ERR_PAUSED)
    (match (map-get? students {student-id: student-id})
      existing-entry (err ERR_ALREADY_LOGGED) ;; Changed from _ to existing-entry
      none (begin
        (map-set students
          {student-id: student-id}
          {
            owner: tx-sender,
            registered-at: block-height,
            active: true,
            outcome-count: u0
          }
        )
        (print {event: "student-registered", student-id: student-id, owner: tx-sender})
        (ok true)
      )
    )
  )
)

(define-public (add-authorized-logger (student-id principal) (logger principal) (role (string-utf8 50)) (can-update bool) (can-delete bool))
  (if (var-get contract-paused)
    (err ERR_PAUSED)
    (if (or (is-student-owner student-id tx-sender) (is-admin tx-sender))
      (match (map-get? authorized-loggers {student-id: student-id, logger: logger})
        existing-entry (err ERR_ALREADY_LOGGED) ;; Changed from _ to existing-entry
        none (begin
          (map-set authorized-loggers
            {student-id: student-id, logger: logger}
            {
              role: role,
              added-at: block-height,
              can-update: can-update,
              can-delete: can-delete
            }
          )
          (print {event: "logger-added", student-id: student-id, logger: logger, role: role})
          (ok true)
        )
      )
      (err ERR_UNAUTHORIZED)
    )
  )
)

(define-public (log-outcome 
  (student-id principal) 
  (description (string-utf8 MAX_DESCRIPTION_LEN)) 
  (metadata (string-utf8 MAX_METADATA_LEN))
  (outcome-type uint)
  (tags (list MAX_TAGS (string-utf8 MAX_TAG_LEN))))
  (if (var-get contract-paused)
    (err ERR_PAUSED)
    (if (has-logger-auth student-id tx-sender)
      (match (get-student student-id)
        student (if (get active student)
          (if (< (get outcome-count student) MAX_OUTCOMES_PER_STUDENT)
            (if (and (validate-description description) (validate-metadata metadata) (validate-tags tags))
              (let
                (
                  (outcome-id (+ (var-get global-outcome-counter) u1))
                  (current-ids (default-to (list) (map-get? student-outcome-ids {student-id: student-id})))
                )
                (var-set global-outcome-counter outcome-id)
                (map-set outcomes
                  {outcome-id: outcome-id}
                  {
                    student-id: student-id,
                    logger: tx-sender,
                    description: description,
                    metadata: metadata,
                    outcome-type: outcome-type,
                    timestamp: (unwrap-panic (get-block-info? time block-height)),
                    block-height: block-height,
                    tags: tags,
                    version: u1,
                    active: true
                  }
                )
                (map-set student-outcome-ids
                  {student-id: student-id}
                  (unwrap-panic (as-max-len? (append current-ids outcome-id) MAX_OUTCOMES_PER_STUDENT))
                )
                (map-set students
                  {student-id: student-id}
                  (merge student {outcome-count: (+ (get outcome-count student) u1)})
                )
                (map-set outcome-versions
                  {outcome-id: outcome-id, version: u1}
                  {
                    description: description,
                    metadata: metadata,
                    updated-by: tx-sender,
                    update-timestamp: (unwrap-panic (get-block-info? time block-height))
                  }
                )
                (print {event: "outcome-logged", outcome-id: outcome-id, student-id: student-id, type: outcome-type})
                (ok outcome-id)
              )
              (err ERR_INVALID_DESCRIPTION) ;; or specific based on validation
            )
            (err ERR_MAX_OUTCOMES_REACHED)
          )
          (err ERR_INVALID_STUDENT)
        )
        (err ERR_INVALID_STUDENT)
      )
      (err ERR_UNAUTHORIZED)
    )
  )
)

(define-public (update-outcome 
  (outcome-id uint) 
  (new-description (string-utf8 MAX_DESCRIPTION_LEN)) 
  (new-metadata (string-utf8 MAX_METADATA_LEN)))
  (if (var-get contract-paused)
    (err ERR_PAUSED)
    (match (map-get? outcomes {outcome-id: outcome-id})
      outcome (let
                (
                  (student-id (get student-id outcome))
                  (current-version (get version outcome))
                  (update-time (unwrap-panic (get-block-info? time block-height)))
                  (orig-block (get block-height outcome))
                )
                (if (and (has-logger-auth student-id tx-sender) (check-can-update student-id tx-sender))
                  (if (< (- block-height orig-block) UPDATE_WINDOW_BLOCKS)
                    (if (and (validate-description new-description) (validate-metadata new-metadata))
                      (let
                        (
                          (new-version (+ current-version u1))
                        )
                        (map-set outcomes
                          {outcome-id: outcome-id}
                          (merge outcome {version: new-version})
                        )
                        (map-set outcome-versions
                          {outcome-id: outcome-id, version: new-version}
                          {
                            description: new-description,
                            metadata: new-metadata,
                            updated-by: tx-sender,
                            update-timestamp: update-time
                          }
                        )
                        (print {event: "outcome-updated", outcome-id: outcome-id, version: new-version})
                        (ok new-version)
                      )
                      (err ERR_INVALID_DESCRIPTION)
                    )
                    (err ERR_UPDATE_WINDOW_EXPIRED)
                  )
                  (err ERR_NO_PERMISSION_TO_UPDATE)
                )
              )
              (err ERR_OUTCOME_NOT_FOUND)
    )
  )
)