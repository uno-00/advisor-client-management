<?php

namespace App\Policies;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;

/**
 * Authorization for every record that has a `user_id` (clients, policies, tasks, templates…):
 * an advisor may only view, change or delete their own records. Registered for each owned model
 * in AppServiceProvider. Use `$this->authorize('update', $client)` in controllers.
 */
class OwnedModelPolicy
{
    public function viewAny(User $user): bool
    {
        return $user->is_active;
    }

    public function create(User $user): bool
    {
        return $user->is_active;
    }

    public function view(User $user, Model $model): bool
    {
        return $this->owns($user, $model);
    }

    public function update(User $user, Model $model): bool
    {
        return $this->owns($user, $model);
    }

    public function delete(User $user, Model $model): bool
    {
        return $this->owns($user, $model);
    }

    private function owns(User $user, Model $model): bool
    {
        return $user->is_active && (int) $model->getAttribute('user_id') === (int) $user->getKey();
    }
}
