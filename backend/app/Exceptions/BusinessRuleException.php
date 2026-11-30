<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * A request that is valid but not allowed by a business rule, e.g. "a lapsed policy cannot become pending"
 * (BR-POL-03) or "an email can only be sent after approval" (BR-SAFE-02).
 * Rendered as 409 { message, code: "rule_violation", rule, data? }.
 */
class BusinessRuleException extends RuntimeException
{
    public function __construct(
        public readonly string $rule,
        string $message,
        public readonly int $status = 409,
        public readonly mixed $data = null,
        /** 'rule_violation' by default; 'duplicate' for likely-duplicate records (BR-CLI-03). */
        public readonly string $errorCode = 'rule_violation',
    ) {
        parent::__construct($message);
    }
}
