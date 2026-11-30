<?php

namespace App\Support;

use Illuminate\Validation\ValidationException;

/**
 * Collects field errors the same way the React app's mock API does, then throws one 422 with all of them.
 * Field keys are the frontend's (camelCase) names so messages land on the right form field.
 */
final class Errors
{
    /** @var array<string, array<int, string>> */
    private array $errors = [];

    public function add(string $field, string $message): self
    {
        $this->errors[$field][] = $message;

        return $this;
    }

    public function has(string $field): bool
    {
        return isset($this->errors[$field]);
    }

    public function any(): bool
    {
        return $this->errors !== [];
    }

    /** @throws ValidationException */
    public function throwIfAny(): void
    {
        if ($this->errors) {
            throw ValidationException::withMessages($this->errors);
        }
    }

    /** @throws ValidationException */
    public static function fail(string $field, string $message): never
    {
        throw ValidationException::withMessages([$field => [$message]]);
    }
}
